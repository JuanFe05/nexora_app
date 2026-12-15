"""Public worker/executor seams with simulated SQL Server and real PostgreSQL.

Database-backed tests: execution belongs to the parent implementation loop.
"""

from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import async_sessionmaker

from nexora.billing.application.sync.executor import SyncRunExecutor
from nexora.billing.domain.sync import SyncStatus
from nexora.billing.infrastructure.persistence.models import (
    AdmissionModel,
    SyncCheckpointModel,
    SyncRunDetailModel,
    SyncRunModel,
    TransactionModel,
)
from nexora.billing.worker.queue import WorkerQueue
from tests.integration.test_billing_sync_engine import Reader

HISTORY = date(2026, 1, 1)
NOW = datetime(2026, 3, 10, 12, tzinfo=UTC)


class HistoricalReader(Reader):
    def __init__(self):
        super().__init__()
        self.adm["fcha_admsn"] = "2026-01-10 03:04:05"
        self.tx["fcha_dcto"] = "2026-01-11 04:05:06"
        self.windows = []
        self.fail_month = None
        self.on_read = None
        self.tracking = False
        self.probes = []

    async def fetch_all(self, query, params):
        if query.name.startswith("billing_ct_"):
            self.probes.append(query.sql)
            return [{"id": 1}] if self.tracking else []
        start, end = params["fecha_inicial"], params["fecha_final"]
        self.windows.append((query.name, start, end))
        if start.month == self.fail_month:
            raise RuntimeError("source interruption")
        column = "fcha_admsn" if query.name == "admisiones" else "fcha_dcto"
        rows = [
            dict(row)
            for row in self.data[query.name]
            if start <= date.fromisoformat(row[column][:10]) <= end
        ]
        if self.on_read:
            self.on_read(query.name, start)
        return rows


@pytest.fixture
async def history_factory(db_session):
    factory = async_sessionmaker(db_session.bind, expire_on_commit=False)
    # Existing cleanup predates checkpoints; isolate the new persisted test state here.
    async with factory.begin() as session:
        await session.execute(delete(SyncCheckpointModel))
    yield factory
    async with factory.begin() as session:
        await session.execute(delete(SyncCheckpointModel))


async def automatic(factory, reader, now=NOW, interval=24):
    queue = WorkerQueue(factory.kw["bind"])
    run_id = await queue.create_automatic_run(
        now.date(),
        HISTORY,
        now.date(),
        reconciliation_interval_hours=interval,
        now=now,
    )
    assert run_id is not None
    status = await SyncRunExecutor(
        session_factory=factory,
        reader=reader,
        history_start=HISTORY,
        reconciliation_interval_hours=interval,
        clock=lambda: now,
        timezone=ZoneInfo("America/Bogota"),
    ).execute(run_id)
    async with factory() as session:
        run = await session.get(SyncRunModel, run_id)
        details = list(
            await session.scalars(
                select(SyncRunDetailModel).where(SyncRunDetailModel.run_id == run_id)
            )
        )
        assert sum(d.deleted_count for d in details) == run.deleted_count
        assert sum(d.inserted_count for d in details) == run.inserted_count
    assert run.status == status
    return run


async def fact(factory, model, source_id):
    async with factory() as session:
        return await session.scalar(select(model).where(model.source_id == source_id))


async def checkpoint(factory, entity="admisiones"):
    async with factory() as session:
        return await session.get(SyncCheckpointModel, entity)


@pytest.mark.parametrize(
    ("entity", "model"),
    [
        ("admisiones", AdmissionModel),
        ("transacciones", TransactionModel),
    ],
)
async def test_old_fact_modified_next_reconciliation_and_retry_idempotent(
    history_factory, entity, model
):
    reader = HistoricalReader()
    row = reader.data[entity][0]
    first = await automatic(history_factory, reader)
    assert first.status == SyncStatus.SUCCESS and first.mode == "INICIAL"
    original = await fact(history_factory, model, row["unco"])
    row["vlr_ttl"] = 999
    changed = await automatic(history_factory, reader, NOW + timedelta(days=1))
    updated = await fact(history_factory, model, row["unco"])
    assert changed.status == SyncStatus.SUCCESS and changed.mode == "RECONCILIACION"
    assert updated.id == original.id and updated.total_value == 999
    assert (
        changed.inserted_count,
        changed.updated_count,
        changed.deleted_count,
        changed.error_count,
    ) == (0, 1, 0, 0)
    replay = await automatic(history_factory, reader, NOW + timedelta(days=2))
    assert (
        replay.inserted_count,
        replay.updated_count,
        replay.deleted_count,
        replay.error_count,
    ) == (0, 0, 0, 0)
    assert replay.unchanged_count == replay.read_count


@pytest.mark.parametrize(
    ("entity", "model", "number"),
    [
        ("admisiones", AdmissionModel, "cnsctvo_admsn"),
        ("transacciones", TransactionModel, "nmro_trnsccn"),
    ],
)
async def test_out_of_order_old_insert(history_factory, entity, model, number):
    reader = HistoricalReader()
    await automatic(history_factory, reader)
    row = dict(reader.data[entity][0])
    row["unco"] += 1
    row[number] += 1
    reader.data[entity].append(row)
    run = await automatic(history_factory, reader, NOW + timedelta(days=1))
    assert run.status == SyncStatus.SUCCESS and run.inserted_count == 1
    assert run.updated_count == run.deleted_count == run.error_count == 0
    assert (await fact(history_factory, model, row["unco"])).total_value == row["vlr_ttl"]


async def test_change_after_chunk_read_detected_on_next_reconciliation(history_factory):
    reader = HistoricalReader()
    await automatic(history_factory, reader)

    def modify(entity, start):
        if entity == "admisiones" and start.month == 2:
            reader.adm["vlr_ttl"] = 888

    reader.on_read = modify
    run = await automatic(history_factory, reader, NOW + timedelta(days=1))
    assert run.updated_count == 0
    assert (await fact(history_factory, AdmissionModel, reader.adm["unco"])).total_value == 150
    reader.on_read = None
    next_run = await automatic(history_factory, reader, NOW + timedelta(days=2))
    assert next_run.updated_count == 1 and next_run.error_count == 0
    assert (await fact(history_factory, AdmissionModel, reader.adm["unco"])).total_value == 888


@pytest.mark.parametrize(
    ("entity", "model", "number"),
    [
        ("admisiones", AdmissionModel, "cnsctvo_admsn"),
        ("transacciones", TransactionModel, "nmro_trnsccn"),
    ],
)
async def test_deletion_reappearance_zero_chunk_and_row_error_guard(
    history_factory, entity, model, number
):
    reader = HistoricalReader()
    row = reader.data[entity][0]
    survivor = dict(row, unco=row["unco"] + 1)
    survivor[number] += 1
    reader.data[entity].append(survivor)
    await automatic(history_factory, reader)
    reader.data[entity] = [survivor]
    removed = await automatic(history_factory, reader, NOW + timedelta(days=1))
    assert removed.deleted_count == 1 and removed.error_count == 0
    assert (await fact(history_factory, model, row["unco"])).deleted_at is not None
    reader.data[entity] = [row, survivor]
    restored = await automatic(history_factory, reader, NOW + timedelta(days=2))
    assert restored.updated_count == 1 and restored.deleted_count == 0
    assert (await fact(history_factory, model, row["unco"])).deleted_at is None
    reader.data[entity] = []
    empty = await automatic(history_factory, reader, NOW + timedelta(days=3))
    assert empty.deleted_count == 0
    assert (await fact(history_factory, model, row["unco"])).deleted_at is None
    async with history_factory() as session:
        detail = await session.scalar(
            select(SyncRunDetailModel).where(
                SyncRunDetailModel.run_id == empty.id,
                SyncRunDetailModel.entity == entity,
            )
        )
        assert "lote vacío" in detail.error_message
    reader.data[entity] = [dict(row, vlr_ttl="invalid"), survivor]
    rejected = await automatic(history_factory, reader, NOW + timedelta(days=4))
    assert rejected.status == SyncStatus.PARTIAL and rejected.error_count > 0
    assert rejected.deleted_count == 0
    assert (await fact(history_factory, model, row["unco"])).deleted_at is None


async def test_interrupted_cycle_preserves_committed_cursor_and_resumes(history_factory):
    reader = HistoricalReader()
    initial = await automatic(history_factory, reader)
    original = await fact(history_factory, AdmissionModel, reader.adm["unco"])
    before = await checkpoint(history_factory)
    assert before.successful_at == initial.started_at and before.cursor is None
    reader.adm["vlr_ttl"] = 777
    reader.fail_month = 2
    failed = await automatic(history_factory, reader, NOW + timedelta(days=1))
    after = await checkpoint(history_factory)
    # An interrupted cycle did not finish: FAILED (PARTIAL means "finished with row errors").
    # The chunk committed before the failure is still counted and its cursor is kept.
    assert failed.status == SyncStatus.FAILED and failed.updated_count == 1
    assert after.cursor == date(2026, 2, 1) and after.covered_until == before.covered_until
    assert after.successful_at == before.successful_at
    assert after.reconciled_at == before.reconciled_at
    assert (await fact(history_factory, AdmissionModel, reader.adm["unco"])).total_value == 777
    reader.windows.clear()
    reader.fail_month = None
    resumed = await automatic(history_factory, reader, NOW + timedelta(days=2))
    assert resumed.status == SyncStatus.SUCCESS and resumed.mode == "RECONCILIACION"
    assert min(start for _, start, _ in reader.windows) == date(2026, 2, 1)
    assert resumed.inserted_count == resumed.updated_count == resumed.deleted_count == 0
    finished = await checkpoint(history_factory)
    assert finished.cursor is None and finished.successful_at == resumed.started_at
    assert finished.reconciled_at == failed.started_at
    final_fact = await fact(history_factory, AdmissionModel, reader.adm["unco"])
    assert final_fact.id == original.id
    async with history_factory() as session:
        admissions = list(await session.scalars(select(AdmissionModel)))
        transactions = list(await session.scalars(select(TransactionModel)))
        assert len(admissions) == len(transactions) == 1
    assert (await fact(history_factory, AdmissionModel, reader.adm["unco"])).total_value == 777


async def test_first_chunk_failure_never_creates_checkpoint(history_factory):
    reader = HistoricalReader()
    reader.fail_month = 1
    run = await automatic(history_factory, reader)
    assert run.status == SyncStatus.FAILED
    assert await checkpoint(history_factory) is None
    assert await fact(history_factory, AdmissionModel, reader.adm["unco"]) is None
    assert run.inserted_count == run.updated_count == run.deleted_count == 0


async def test_modes_and_tracking_probe_never_change_extraction(history_factory):
    reader = HistoricalReader()
    reader.tracking = True
    first = await automatic(history_factory, reader, interval=72)
    assert first.mode == "INICIAL" and first.change_tracking_available is True
    assert first.strategy == "RECONCILIACION_HASH"
    reader.windows.clear()
    incremental = await automatic(history_factory, reader, NOW + timedelta(days=1), interval=72)
    assert incremental.mode == "INCREMENTAL"
    assert min(start for _, start, _ in reader.windows) == NOW.date()
    due = await automatic(history_factory, reader, NOW + timedelta(days=3), interval=72)
    assert due.mode == "RECONCILIACION" and due.strategy == "RECONCILIACION_HASH"
    assert all(query.startswith("SELECT ") for query in reader.probes)


async def test_postgres_chunk_failure_rolls_back_facts_and_cursor(history_factory):
    reader = HistoricalReader()
    february = dict(
        reader.adm,
        unco=reader.adm["unco"] + 1,
        cnsctvo_admsn=reader.adm["cnsctvo_admsn"] + 1,
        fcha_admsn="2026-02-10 03:04:05",
    )
    reader.data["admisiones"].append(february)
    await automatic(history_factory, reader)
    before = await checkpoint(history_factory)
    february["vlr_ttl"] = -1
    failed = await automatic(history_factory, reader, NOW + timedelta(days=1))
    after = await checkpoint(history_factory)
    assert failed.status == SyncStatus.PARTIAL
    assert after.cursor == date(2026, 2, 1)
    assert after.successful_at == before.successful_at
    assert after.reconciled_at == before.reconciled_at
    assert (await fact(history_factory, AdmissionModel, february["unco"])).total_value == 150
    february["vlr_ttl"] = 444
    resumed = await automatic(history_factory, reader, NOW + timedelta(days=2))
    assert resumed.status == SyncStatus.SUCCESS
    assert resumed.inserted_count == 0 and resumed.updated_count == 1
    assert (await fact(history_factory, AdmissionModel, february["unco"])).total_value == 444
    assert (await checkpoint(history_factory)).cursor is None


def test_migration_additive_roundtrip(settings):
    from argparse import Namespace

    from alembic import command
    from alembic.config import Config
    from sqlalchemy import create_engine, inspect

    config = Config("alembic.ini")
    config.set_main_option("sqlalchemy.url", settings.database_url)
    config.cmd_opts = Namespace(x=[f"url={settings.database_url}"])
    engine = create_engine(settings.database_url)
    try:
        command.downgrade(config, "0014_billing_storage_patterns")
        try:
            with engine.connect() as connection:
                assert not inspect(connection).has_table(
                    "sincronizacion_checkpoint", schema="billing"
                )
                assert inspect(connection).has_table("admisiones", schema="billing")
        finally:
            command.upgrade(config, "head")
        with engine.connect() as connection:
            assert inspect(connection).has_table("sincronizacion_checkpoint", schema="billing")
    finally:
        engine.dispose()


async def test_failure_after_checkpoint_write_rolls_back_the_whole_chunk(
    history_factory, monkeypatch
):
    """The cursor is written in the chunk's transaction: a later failure persists nothing."""
    from nexora.billing.application.sync import executor as module

    original = module.advance

    async def fail_after_advance(session, entity, *args, **kwargs):
        await original(session, entity, *args, **kwargs)
        if getattr(entity, "value", entity) == "admisiones":
            raise RuntimeError("failure after the checkpoint SQL already ran")

    monkeypatch.setattr(module, "advance", fail_after_advance)
    reader = HistoricalReader()
    run = await automatic(history_factory, reader)

    assert run.status != SyncStatus.SUCCESS
    assert await checkpoint(history_factory, "admisiones") is None
    assert await fact(history_factory, AdmissionModel, reader.adm["unco"]) is None


async def test_date_moved_after_its_month_was_read_converges_next_run(
    history_factory,
):
    """Documented transient: a row moved to an already-read month looks missing from its old month.

    It is soft-marked until the next full reconciliation, which restores it.
    """
    reader = HistoricalReader()
    moved = reader.adm
    moved["fcha_admsn"] = "2026-02-10 03:04:05"
    survivor = dict(moved, unco=moved["unco"] + 1, fcha_admsn="2026-02-12 01:00:00")
    survivor["cnsctvo_admsn"] += 1
    reader.data["admisiones"].append(survivor)
    await automatic(history_factory, reader)

    def move_to_january(entity, start):
        if entity == "admisiones" and start.month == 1:
            moved["fcha_admsn"] = "2026-01-10 03:04:05"

    reader.on_read = move_to_january
    transient = await automatic(history_factory, reader, NOW + timedelta(days=1))
    assert transient.deleted_count == 1
    assert (await fact(history_factory, AdmissionModel, moved["unco"])).deleted_at is not None

    reader.on_read = None
    converged = await automatic(history_factory, reader, NOW + timedelta(days=2))
    row = await fact(history_factory, AdmissionModel, moved["unco"])
    assert converged.deleted_count == 0 and converged.updated_count == 1
    assert row.deleted_at is None
    assert row.admission_date.date() == date(2026, 1, 10)
