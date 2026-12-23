"""The review stage works without dedicated decision metadata."""
from datetime import datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import pytest

from nexora.billing.application.returns import ReturnService
from nexora.billing.infrastructure.repositories.returns import ReturnRepository


@pytest.mark.parametrize("method,state", [("approve", "APROBADA"),
                                         ("cancel", "CANCELADA")])
@pytest.mark.parametrize("kind", ["ADMISION", "TRANSACCION"])
async def test_review_without_metadata(method, state, kind):
    creator, reviewer, advisor = uuid4(), uuid4(), uuid4()
    row = SimpleNamespace(id=uuid4(), created_by=creator, assigned_to=advisor,
                          record_type=kind, record_id=uuid4(), status="PENDIENTE",
                          review_status="PENDIENTE_REVISION")
    repo = SimpleNamespace(get=AsyncMock(return_value=row), flush=AsyncMock(), event=Mock(),
                           notify=AsyncMock(), realtime=AsyncMock(),
                           assignable_advisors=AsyncMock(return_value=[advisor]))
    supports = SimpleNamespace(find_record=AsyncMock(return_value={
        "numero_factura": None, "fecha_entrega_soportes": datetime.now(), "numero": "123"}),
        list_supports=AsyncMock(return_value=[object()]))
    service = ReturnService(repo, supports, storage=None, root=None, max_bytes=1024,
                            now=datetime.now)
    args = () if method == "approve" else (" Nota ",)
    assert await getattr(service, method)(row.id, reviewer, *args) is row
    assert row.review_status == state
    assert row.status == ("PENDIENTE" if method == "approve" else "CANCELADA")
    assert set(vars(row)) == {"id", "created_by", "assigned_to", "record_type", "record_id",
                              "status", "review_status"}
    repo.event.assert_called_once_with(row.id, state, reviewer, *(('Nota',) if args else ()))
    repo.flush.assert_awaited_once()
    if args:
        assert repo.notify.await_args.args[0] == creator
        assert repo.notify.await_args.args[3] == "Nota"
        repo.realtime.assert_awaited_once_with(row, "return.updated", [creator])
    else:
        supports.find_record.assert_awaited_once()
        supports.list_supports.assert_awaited_once()
        repo.assignable_advisors.assert_awaited_once_with(advisor)
        assert repo.notify.await_args.args[0] == advisor
        assert repo.realtime.await_count == 2


def test_no_procede_is_not_an_available_decision():
    from nexora.billing.presentation.http.v1.returns_router import returns_router
    from nexora.identity_access.domain.value_objects.access_catalog import (
        PERMISSION_CATALOG, ROLE_DEFAULT_PERMISSIONS,
    )

    assert not hasattr(ReturnService, "reject")
    assert all(not route.path.endswith("/no-procede") for route in returns_router.routes)
    assert "facturacion.devoluciones.rechazar" not in {p.code for p in PERMISSION_CATALOG}
    assert all("facturacion.devoluciones.rechazar" not in permissions
               for permissions in ROLE_DEFAULT_PERMISSIONS.values())


def test_projection_contains_only_retained_review_fields():
    query, _ = ReturnRepository(None)._joined()
    fields = set(query.selected_columns.keys())
    removed = {"_".join(parts) for parts in (("id", "decide"), ("decidida", "por"),
               ("fecha", "decision"), ("observacion", "decision"))}
    assert removed.isdisjoint(fields)
    assert {"estado_revision", "creada_por", "fecha_creacion"} <= fields


def test_read_visibility_needs_no_decision_metadata():
    user = uuid4()
    service = ReturnService(None, None, storage=None, root=None, max_bytes=1024, now=datetime.now)
    service.read_user = user
    row = SimpleNamespace(created_by=uuid4(), assigned_to=user, review_status="APROBADA")
    assert not service._visible(row)
    service.read_assigned = True
    assert service._visible(row)
    row.review_status = "PENDIENTE_REVISION"
    assert not service._visible(row)
    service.read_pending = True
    assert service._visible(row)
    row.created_by = user
    service.read_pending = False
    assert service._visible(row)
