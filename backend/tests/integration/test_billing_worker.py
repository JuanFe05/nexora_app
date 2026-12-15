import asyncio
from datetime import UTC, date, datetime, timedelta
from uuid import uuid4

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.schema import CreateSchema, DropSchema

from nexora.billing.domain.sync import SyncStatus
from nexora.billing.infrastructure.persistence.models import (
    SyncCheckpointModel as Checkpoint,
)
from nexora.billing.infrastructure.persistence.models import (
    SyncRunDetailModel as Detail,
)
from nexora.billing.infrastructure.persistence.models import (
    SyncRunModel as Run,
)
from nexora.billing.infrastructure.persistence.models import (
    SyncWorkerStateModel as WorkerState,
)
from nexora.billing.worker.main import healthcheck
from nexora.billing.worker.queue import WorkerQueue

DAY = date(2026, 3, 10)
WINDOW = (DAY - timedelta(days=31), DAY - timedelta(days=1))


@pytest.fixture(scope="session")
def migrated_database():
    # These tests create only their worker tables in a private schema; no database-wide downgrade.
    pass


@pytest.fixture
def clean_tables():
    # The private schema is removed by worker_db.
    pass


@pytest.fixture
async def worker_db(settings):
    schema = f"worker_test_{uuid4().hex}"
    engine = create_async_engine(
        settings.database_url, execution_options={"schema_translate_map": {"billing": schema}}
    )
    try:
        async with engine.begin() as connection:
            await connection.execute(CreateSchema(schema))
            for table in (
                Run.__table__,
                Detail.__table__,
                WorkerState.__table__,
                Checkpoint.__table__,
            ):
                await connection.run_sync(table.create)
        try:
            yield WorkerQueue(engine), async_sessionmaker(engine, expire_on_commit=False)
        finally:
            async with engine.begin() as connection:
                await connection.execute(DropSchema(schema, cascade=True))
    finally:
        await engine.dispose()


async def test_automatic_history_and_duplicate_rejection(worker_db):
    queue, sessions = worker_db
    assert not await queue.has_automatic_run(DAY)
    run_id = await queue.create_automatic_run(DAY, *WINDOW)
    assert run_id is not None
    assert await queue.claim_next_pending() is None
    async with sessions.begin() as session:
        run = await session.get(Run, run_id)
        assert (run.run_type, run.scheduled_date, run.query) == ("AUTOMATICA", DAY, "COMPLETA")
        assert (run.status, run.window_start, run.window_end) == ("RUNNING", *WINDOW)
        assert run.started_at is not None and run.requested_by_user_id is None
        run.status = SyncStatus.SUCCESS
        run.read_count = 7
    assert await queue.has_automatic_run(DAY)
    assert await queue.create_automatic_run(DAY, *WINDOW) is None
    async with sessions() as session:
        (run,) = (await session.scalars(select(Run))).all()
        assert (run.id, run.status, run.read_count) == (run_id, "SUCCESS", 7)


async def test_manual_claim_once_and_blocks_automatic_without_changing_manual(worker_db):
    queue, sessions = worker_db
    async with sessions.begin() as session:
        manual = Run(query="ADMISIONES", status="PENDING", read_count=3)
        session.add(manual)
    assert await queue.create_automatic_run(DAY, *WINDOW) is None
    async with sessions() as session:
        (run,) = (await session.scalars(select(Run))).all()
        assert (run.id, run.run_type, run.status, run.started_at, run.read_count) == (
            manual.id,
            "MANUAL",
            "PENDING",
            None,
            3,
        )
    claims = await asyncio.gather(queue.claim_next_pending(), queue.claim_next_pending())
    assert claims.count(manual.id) == claims.count(None) == 1
    assert await queue.create_automatic_run(DAY, *WINDOW) is None
    async with sessions() as session:
        (run,) = (await session.scalars(select(Run))).all()
        assert (run.id, run.status, run.read_count) == (manual.id, "RUNNING", 3)
        assert run.started_at is not None and run.scheduled_date is None
    assert not await queue.has_automatic_run(DAY)


async def test_recovery_finalizes_only_running_runs_and_nonfinal_details(worker_db):
    queue, sessions = worker_db
    async with sessions.begin() as session:
        stale = Run(query="COMPLETA", status="RUNNING", read_count=4)
        complete = Run(query="COMPLETA", status="SUCCESS")
        session.add_all([stale, complete])
        await session.flush()
        for index, (entity, status) in enumerate(
            [("empresas", "RUNNING"), ("pacientes", "PENDING"), ("sexos", "SUCCESS")], start=1
        ):
            session.add(Detail(run_id=stale.id, entity=entity, status=status, order=index))
    await queue.recover_stale_runs()
    async with sessions() as session:
        run = await session.get(Run, stale.id)
        reason = "Interrumpida por reinicio del worker"
        assert (run.status, run.error_message, run.read_count) == ("FAILED", reason, 4)
        assert run.finished_at is not None
        assert (await session.get(Run, complete.id)).status == "SUCCESS"
        details = (await session.scalars(select(Detail).order_by(Detail.order))).all()
        assert [(d.status, d.error_message, d.finished_at) for d in details] == [
            ("FAILED", reason, run.finished_at),
            ("SKIPPED", reason, run.finished_at),
            ("SUCCESS", None, None),
        ]
    async with sessions.begin() as session:
        pending = Run(query="ADMISIONES", status="PENDING")
        session.add(pending)
    await queue.recover_stale_runs()
    assert await queue.claim_next_pending() == pending.id


async def test_heartbeat_upsert_and_healthcheck_cutoff(worker_db, capsys):
    queue, sessions = worker_db
    moment = datetime(2026, 3, 10, tzinfo=UTC)
    assert await healthcheck(queue, 5, lambda: moment) == 1
    await queue.heartbeat(False, startup=True)
    async with sessions.begin() as session:
        (row,) = (await session.scalars(select(WorkerState))).all()
        assert row.id == 1 and row.automatic_enabled is False
        assert row.started_at == row.last_heartbeat_at
        row.started_at = moment
    await queue.heartbeat(True)
    async with sessions() as session:
        (row,) = (await session.scalars(select(WorkerState))).all()
        assert row.started_at == moment and row.automatic_enabled is True
        last = row.last_heartbeat_at
    for interval, threshold in [(5, 30), (20, 60)]:
        assert (
            await healthcheck(
                queue, interval, lambda threshold=threshold: last + timedelta(seconds=threshold)
            )
            == 0
        )
        assert (
            await healthcheck(
                queue,
                interval,
                lambda threshold=threshold: last + timedelta(seconds=threshold, microseconds=1),
            )
            == 1
        )
    await queue.heartbeat(False, startup=True)
    async with sessions() as session:
        (row,) = (await session.scalars(select(WorkerState))).all()
        assert row.started_at == row.last_heartbeat_at and row.started_at > moment
        assert row.automatic_enabled is False
    assert capsys.readouterr() == ("", "")
