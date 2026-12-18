from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest

from nexora.billing.application.returns import ReturnService


def _service(rows):
    repo = SimpleNamespace(get=AsyncMock(side_effect=lambda key, **kw: rows.get(key)))
    service = ReturnService(
        repo, None, storage=None, root=None, max_bytes=1024, now=lambda: None
    )
    service.detail = AsyncMock(side_effect=lambda key, *a, **kw: {"id": str(key)})
    return service


@pytest.mark.parametrize("decision", ["NO_PROCEDE", "CANCELADA"])
async def test_advisor_history_skips_hidden_cycles_without_failing(decision):
    advisor, hidden_id, new_id = uuid4(), uuid4(), uuid4()
    rows = {
        hidden_id: SimpleNamespace(
            id=hidden_id, previous_id=None, assigned_to=advisor, review_status=decision
        ),
        new_id: SimpleNamespace(
            id=new_id, previous_id=hidden_id, assigned_to=advisor, review_status="APROBADA"
        ),
    }
    result = await _service(rows).history(new_id, advisor, advisor=True)
    assert [item["id"] for item in result] == [str(new_id)]


async def test_advisor_history_reaches_approved_cycle_behind_a_hidden_one():
    advisor, first, hidden, last = uuid4(), uuid4(), uuid4(), uuid4()
    rows = {
        first: SimpleNamespace(
            id=first, previous_id=None, assigned_to=advisor, review_status="APROBADA"
        ),
        hidden: SimpleNamespace(
            id=hidden, previous_id=first, assigned_to=advisor, review_status="CANCELADA"
        ),
        last: SimpleNamespace(
            id=last, previous_id=hidden, assigned_to=advisor, review_status="APROBADA"
        ),
    }
    result = await _service(rows).history(last, advisor, advisor=True)
    assert [item["id"] for item in result] == [str(first), str(last)]
