"""A failing resource event must never abort the finish of a synchronization run."""
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

from nexora.billing.domain.sync import SyncStatus
from nexora.billing.infrastructure.sync import run_repository


def _fake_factory(run_id, outcome):
    session = SimpleNamespace(
        execute=AsyncMock(return_value=SimpleNamespace(scalar_one_or_none=lambda: run_id)),
        scalar=AsyncMock(return_value=uuid4()),  # a changed admission/transaction detail exists
    )

    @asynccontextmanager
    async def begin_nested():
        try:
            yield
        except Exception:
            outcome.append("savepoint-rollback")
            raise

    session.begin_nested = begin_nested

    @asynccontextmanager
    async def begin():
        try:
            yield session
        except Exception:
            outcome.append("rollback")
            raise
        else:
            outcome.append("commit")

    return SimpleNamespace(begin=begin)


async def test_event_append_failure_does_not_abort_finish(monkeypatch):
    run_id, outcome = uuid4(), []
    monkeypatch.setattr(
        run_repository, "radicador_changed", AsyncMock(side_effect=RuntimeError("outbox down"))
    )

    await run_repository.RunRepository(_fake_factory(run_id, outcome)).finish(
        run_id, SyncStatus.SUCCESS, datetime.now(UTC)
    )

    # The finish transaction commits; only the event's savepoint is rolled back.
    assert outcome == ["savepoint-rollback", "commit"]


async def test_event_is_appended_once_inside_the_finish_transaction(monkeypatch):
    run_id, outcome = uuid4(), []
    append = AsyncMock()
    monkeypatch.setattr(run_repository, "radicador_changed", append)

    await run_repository.RunRepository(_fake_factory(run_id, outcome)).finish(
        run_id, SyncStatus.SUCCESS, datetime.now(UTC)
    )

    assert outcome == ["commit"]
    append.assert_awaited_once()
    assert append.await_args.args[1:] == (None, None, "sync")
