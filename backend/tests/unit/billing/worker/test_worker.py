import asyncio
import logging
from datetime import UTC, date, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4
from zoneinfo import ZoneInfo

import pytest

from nexora.billing.domain.sync import SyncStatus
from nexora.billing.worker import main as worker_main
from nexora.billing.worker.poller import poll
from nexora.billing.worker.scheduler import AutomaticScheduler

BOGOTA = ZoneInfo("America/Bogota")


def settings(**overrides):
    defaults = {
        "sync_schedule_hour": 6,
        "sync_schedule_minute": 0,
        "sync_timezone": "America/Bogota",
        "sync_auto_enabled": True,
        "sync_auto_lookback_days": 30,
        "sync_poll_interval_seconds": 0,
    }
    return SimpleNamespace(**(defaults | overrides))


class Executor:
    def __init__(self):
        self.calls = []

    async def execute(self, run_id):
        self.calls.append(run_id)
        return SyncStatus.SUCCESS


class Queue:
    def __init__(self):
        self.runs = {}

    async def has_automatic_run(self, day):
        return day in self.runs

    async def create_automatic_run(self, day, start, end):
        if day in self.runs:
            return None
        run_id = uuid4()
        self.runs[day] = (start, end, run_id)
        return run_id


def test_schedule_survives_restart_and_ignores_server_timezone(monkeypatch):
    monkeypatch.setenv("TZ", "Asia/Tokyo")
    now = datetime(2026, 3, 10, 5, 59, tzinfo=BOGOTA)
    scheduler = AutomaticScheduler(settings(), Queue(), Executor(), lambda: now)
    trigger = scheduler.trigger
    first = trigger.get_next_fire_time(None, now)
    assert trigger.timezone.key == "America/Bogota"
    assert first == datetime(2026, 3, 10, 6, tzinfo=BOGOTA)
    assert first.astimezone(UTC) == datetime(2026, 3, 10, 11, tzinfo=UTC)
    assert trigger.get_next_fire_time(first, first) == datetime(2026, 3, 11, 6, tzinfo=BOGOTA)
    restarted = AutomaticScheduler(settings(), Queue(), Executor(), lambda: now.astimezone(UTC))
    assert scheduler.next_run_time() == restarted.next_run_time() == first
    (job,) = restarted.scheduler.get_jobs()
    assert job.trigger == restarted.trigger
    assert job.coalesce is True and job.max_instances == 1 and job.misfire_grace_time == 3600


@pytest.mark.parametrize(
    ("lookback", "expected_start"), [(30, date(2026, 2, 7)), (0, date(2026, 3, 9))]
)
async def test_catch_up_creates_previous_day_window_once(lookback, expected_start):
    queue, executor = Queue(), Executor()
    now = datetime(2026, 3, 10, 6, 1, tzinfo=BOGOTA)
    config = settings(sync_auto_lookback_days=lookback)
    await AutomaticScheduler(config, queue, executor, lambda: now).catch_up()
    restarted = AutomaticScheduler(config, queue, executor, lambda: now)
    await restarted.catch_up()
    await restarted.run_automatic()
    start, end, run_id = queue.runs[date(2026, 3, 10)]
    assert (start, end) == (expected_start, date(2026, 3, 9))
    assert executor.calls == [run_id]


@pytest.mark.parametrize(("enabled", "hour"), [(True, 5), (False, 7)])
async def test_no_catch_up_before_schedule_or_when_disabled(enabled, hour):
    queue, executor = Queue(), Executor()
    now = datetime(2026, 3, 10, hour, 59, tzinfo=BOGOTA)
    scheduler = AutomaticScheduler(
        settings(sync_auto_enabled=enabled), queue, executor, lambda: now
    )
    assert bool(scheduler.scheduler.get_jobs()) is enabled
    await scheduler.catch_up()
    assert not queue.runs and not executor.calls


async def test_poller_survives_executor_exception_and_reports_disabled(caplog):
    # Alembic's fileConfig (run by integration tests) disables already-created loggers.
    logging.getLogger("nexora.billing.worker.runner").disabled = False
    first, second = uuid4(), uuid4()
    pending = iter((first, second))
    stop = asyncio.Event()
    heartbeats, failed, events = [], [], []

    class PollQueue:
        async def heartbeat(self, enabled):
            heartbeats.append(enabled)
            events.append("heartbeat")

        async def claim_next_pending(self):
            events.append("claim")
            return next(pending, None)

        async def fail_run(self, run_id, message):
            failed.append((run_id, message))

    class FlakyExecutor(Executor):
        async def execute(self, run_id):
            await super().execute(run_id)
            if run_id == first:
                raise RuntimeError("do not log this exception message")
            stop.set()
            return SyncStatus.SUCCESS

    executor = FlakyExecutor()
    await asyncio.wait_for(
        poll(settings(sync_auto_enabled=False), PollQueue(), executor, stop), timeout=2
    )
    assert executor.calls == [first, second]
    assert heartbeats and all(enabled is False for enabled in heartbeats)
    assert events[0] == "heartbeat" and all(
        events[i - 1] == "heartbeat" for i, event in enumerate(events) if event == "claim"
    )
    assert failed == [(first, "Error inesperado del worker")]
    assert "RuntimeError" in caplog.text
    assert "do not log this exception message" not in caplog.text


async def test_shutdown_drains_current_run_after_keeping_heartbeat_alive():
    claimed = uuid4()
    started = asyncio.Event()
    stop = asyncio.Event()
    heartbeat_during_run = asyncio.Event()
    finish = asyncio.Event()
    queue = SimpleNamespace(
        claim_next_pending=AsyncMock(return_value=claimed),
        fail_run=AsyncMock(),
    )

    async def heartbeat(enabled):
        if started.is_set():
            heartbeat_during_run.set()

    queue.heartbeat = heartbeat

    async def hold_run(run_id):
        assert run_id == claimed
        started.set()
        await finish.wait()
        return SyncStatus.SUCCESS

    executor = SimpleNamespace(execute=AsyncMock(side_effect=hold_run))
    async with asyncio.TaskGroup() as tasks:
        tasks.create_task(poll(settings(), queue, executor, stop))
        try:
            await asyncio.wait_for(heartbeat_during_run.wait(), timeout=2)
        finally:
            stop.set()
            finish.set()
    queue.claim_next_pending.assert_awaited_once_with()
    queue.fail_run.assert_not_awaited()
    executor.execute.assert_awaited_once_with(claimed)


async def test_shutdown_after_claim_records_failure_without_executing():
    run_id, stop = uuid4(), asyncio.Event()

    async def claim():
        stop.set()
        return run_id

    queue = SimpleNamespace(heartbeat=AsyncMock(), claim_next_pending=claim, fail_run=AsyncMock())
    executor = SimpleNamespace(execute=AsyncMock())
    await asyncio.wait_for(poll(settings(), queue, executor, stop), timeout=2)
    queue.fail_run.assert_awaited_once_with(run_id, "Interrumpida por apagado del worker")
    executor.execute.assert_not_awaited()


@pytest.mark.parametrize(("heartbeat_age", "exit_code"), [(30, 0), (31, 1), (None, 1)])
def test_healthcheck_flag_exits_without_starting_worker(
    monkeypatch, capsys, heartbeat_age, exit_code
):
    now = datetime(2026, 3, 10, tzinfo=UTC)
    last = None if heartbeat_age is None else now - timedelta(seconds=heartbeat_age)
    database = SimpleNamespace(engine=object(), dispose=AsyncMock())
    container = SimpleNamespace(
        database=database, settings=settings(), clock=SimpleNamespace(now=lambda: now)
    )
    queue = SimpleNamespace(last_heartbeat=AsyncMock(return_value=last))
    serve = AsyncMock()
    monkeypatch.setattr(worker_main, "build_container", lambda _: container)
    monkeypatch.setattr(worker_main, "get_settings", lambda: container.settings)
    monkeypatch.setattr(worker_main, "WorkerQueue", lambda _: queue)
    monkeypatch.setattr(worker_main, "_serve", serve)
    assert worker_main.main(["--healthcheck"]) == exit_code
    assert capsys.readouterr() == ("", "")
    database.dispose.assert_awaited_once_with()
    serve.assert_not_awaited()
