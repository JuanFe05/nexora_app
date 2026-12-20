"""Delivery is atomically appended through the existing outbox."""
from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch
from uuid import uuid4

import pytest

from nexora.billing.infrastructure.repositories.supports import (
    ADMISSION,
    TRANSACTION,
    SupportRepository,
)


@pytest.mark.parametrize("kind", [ADMISSION, TRANSACTION])
async def test_mark_delivered_appends_minimal_event_on_same_session(kind):
    record_id, user_id, status = uuid4(), uuid4(), uuid4()
    row = SimpleNamespace()
    session = SimpleNamespace(execute=AsyncMock(side_effect=[
        Mock(scalar_one=Mock(return_value=status)), Mock(scalar_one=Mock(return_value=row)),
    ]))
    now = datetime.now(UTC)
    with patch(
        "nexora.billing.infrastructure.realtime.outbox.append", new_callable=AsyncMock,
    ) as emit:
        await SupportRepository(session).mark_delivered(kind, record_id, user_id, now)
    emit.assert_awaited_once_with(
        session, "support.delivered",
        {"tipo_registro": kind.record_type, "id_registro": str(record_id)}, scope="CATALOGOS",
    )
    assert row.management_status_id == status
    assert row.supports_delivered_at == now and row.sent_by_user_id == user_id
