"""CLI and lifecycle for the independent billing worker."""

import argparse
import asyncio
import logging
import signal
from collections.abc import Callable
from datetime import datetime, timedelta
from types import FrameType
from zoneinfo import ZoneInfo

from sqlalchemy.ext.asyncio import async_sessionmaker

from nexora.billing.worker.poller import poll
from nexora.billing.worker.ports import SyncExecutor
from nexora.billing.worker.queue import WorkerQueue
from nexora.billing.worker.scheduler import AutomaticScheduler
from nexora.bootstrap.container import Container, build_container
from nexora.bootstrap.event_loop import loop_factory
from nexora.bootstrap.settings import get_settings

logger = logging.getLogger(__name__)


def build_worker(container: Container) -> SyncExecutor:
    # Import lazily: the healthcheck needs PostgreSQL, not the sync engine.
    from nexora.billing.application.sync.executor import SyncRunExecutor

    return SyncRunExecutor(
        session_factory=async_sessionmaker(
            container.database.engine, expire_on_commit=False, autoflush=False
        ),
        reader=container.sqlserver,
        timezone=ZoneInfo(container.settings.sync_timezone),
        clock=container.clock.now,
        history_start=container.settings.sync_history_start_date,
        reconciliation_interval_hours=container.settings.sync_reconciliation_interval_hours,
    )


async def healthcheck(queue: WorkerQueue, poll_interval: int, now: Callable[[], datetime]) -> int:
    last = await queue.last_heartbeat()
    threshold = timedelta(seconds=max(30, 3 * poll_interval))
    return 0 if last is not None and now() - last <= threshold else 1


async def _serve(container: Container, queue: WorkerQueue, stop: asyncio.Event) -> None:
    settings = container.settings
    executor = build_worker(container)
    await queue.recover_stale_runs()
    await queue.heartbeat(settings.sync_auto_enabled, startup=True)
    scheduler = AutomaticScheduler(settings, queue, executor, container.clock.now, stop)
    scheduler.scheduler.start()
    catch_up = asyncio.create_task(scheduler.catch_up())
    poller = asyncio.create_task(poll(settings, queue, executor, stop))
    try:
        await stop.wait()
    finally:
        stop.set()
        try:
            await scheduler.close()
        finally:
            await asyncio.gather(catch_up, poller)


async def _run(*, check_only: bool) -> int:
    container = build_container(get_settings())
    try:
        queue = WorkerQueue(container.database.engine)
        if check_only:
            return await healthcheck(
                queue, container.settings.sync_poll_interval_seconds, container.clock.now
            )

        stop = asyncio.Event()
        loop = asyncio.get_running_loop()

        def request_stop(_signum: int, _frame: FrameType | None) -> None:
            loop.call_soon_threadsafe(stop.set)

        previous = {}
        try:
            for signum in (signal.SIGINT, signal.SIGTERM):
                previous[signum] = signal.signal(signum, request_stop)
            await _serve(container, queue, stop)
        finally:
            for signum, handler in previous.items():
                signal.signal(signum, handler)
        return 0
    finally:
        await container.database.dispose()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Independent billing synchronization worker")
    parser.add_argument(
        "--healthcheck", action="store_true", help="check worker heartbeat and exit"
    )
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    try:
        return asyncio.run(_run(check_only=args.healthcheck), loop_factory=loop_factory)
    except Exception as exc:
        logger.error(
            "Billing worker %s failed: %s",
            "healthcheck" if args.healthcheck else "process",
            type(exc).__name__,
        )
        return 1
