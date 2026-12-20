"""Resource publisher contracts without a database."""
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from nexora.billing.infrastructure.realtime import publisher


@pytest.mark.parametrize("record_type", ["ADMISION", "TRANSACCION", None])
async def test_radicador_payload_scope_and_dedupe(monkeypatch, record_type):
    append = AsyncMock(return_value=1)
    monkeypatch.setattr(publisher.outbox, "append", append)
    session = AsyncSession()
    record_id = uuid4() if record_type else None
    async with session.begin():
        await publisher.radicador_changed(session, record_type, record_id, "return.created")
        await publisher.radicador_changed(session, record_type, record_id, "return.approved")
    append.assert_awaited_once_with(session, "radicador.changed", {
        "tipo_registro": record_type,
        "id_registro": str(record_id) if record_id else None,
        "causa": "return.created",
    }, scope="CATALOGOS")
    async with session.begin():
        await publisher.radicador_changed(session, record_type, record_id, "sync")
    assert append.await_count == 2
    await session.close()


async def test_catalog_dedupe_is_per_slug_and_transaction(monkeypatch):
    append = AsyncMock()
    monkeypatch.setattr(publisher.outbox, "append", append)
    session = AsyncSession()
    async with session.begin():
        assert append.await_count == 0
        await publisher.catalog_changed(session, "estados-gestion", "created")
        await publisher.catalog_changed(session, "estados-gestion", "updated")
        await publisher.catalog_changed(session, "motivos-devoluciones", "deleted")
    assert append.await_count == 2
    assert append.await_args_list[0].args == (session, "catalog.changed", {
        "catalogo": "estados-gestion", "causa": "created",
    })
    assert append.await_args_list[0].kwargs == {"scope": "CATALOGOS"}
    async with session.begin():
        await publisher.catalog_changed(session, "estados-gestion", "deleted")
    assert append.await_count == 3
    await session.close()


async def test_failed_append_can_retry_and_rollback_resets_dedupe(monkeypatch):
    append = AsyncMock(side_effect=[RuntimeError("failed"), 1, 2])
    monkeypatch.setattr(publisher.outbox, "append", append)
    session = AsyncSession()
    async with session.begin():
        with pytest.raises(RuntimeError, match="failed"):
            await publisher.catalog_changed(session, "estados-gestion", "created")
        await publisher.catalog_changed(session, "estados-gestion", "created")
        await session.rollback()
    async with session.begin():
        await publisher.catalog_changed(session, "estados-gestion", "created")
    assert append.await_count == 3
    await session.close()
