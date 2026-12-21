"""Database-free visibility contract checks."""
from datetime import datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import pytest
from sqlalchemy.dialects import postgresql

from nexora.billing.application.returns import ReturnError, ReturnService
from nexora.billing.infrastructure.repositories.returns import (
    VIEWS,
    ReturnFilters,
    ReturnRepository,
)


def test_removed_view():
    assert set(VIEWS) == {"creadas", "mias", "gestionadas"}


def test_creator_mias_has_no_lifecycle_restriction():
    user = uuid4()
    sql = str(ReturnRepository.view_predicate(ReturnFilters(view="mias", created_by=user)).compile(
        dialect=postgresql.dialect(), compile_kwargs={"literal_binds": True}))
    assert str(user) in sql
    assert "id_usuario_crea" in sql
    # The creator branch has no lifecycle restriction; only the assigned branch is gated.
    assert f"id_usuario_crea = '{user}' OR" in sql


@pytest.mark.parametrize("view", ["creadas", "gestionadas"])
def test_auxiliar_views_are_not_creator_scoped(view):
    sql = str(ReturnRepository.view_predicate(ReturnFilters(view=view)))
    assert "id_usuario_crea" not in sql
    assert "id_usuario_" + "decide" not in sql


@pytest.mark.parametrize("view", ["mias", "gestionadas"])
def test_advisor_views_use_assignment_uuid(view):
    user = uuid4()
    predicate = ReturnRepository.view_predicate(ReturnFilters(view=view, only_assigned_to=user))
    sql = str(predicate.compile(
        dialect=postgresql.dialect(), compile_kwargs={"literal_binds": True}))
    assert str(user) in sql
    assert "id_usuario_asignado" in sql
    assert "APROBADA" in sql


@pytest.mark.parametrize("view,statuses", [
    ("mias", ("PENDIENTE", "EN_GESTION")),
    ("gestionadas", ("REENVIADA", "ACEPTADA", "CERRADA")),
])
@pytest.mark.parametrize("creator_param", ["creada_por", "created_by"])
async def test_advisor_creator_filter_preserves_view(monkeypatch, view, statuses, creator_param):
    from nexora.billing.presentation.http.v1 import returns_router as module
    user, creator = uuid4(), uuid4()
    principal = SimpleNamespace(user=SimpleNamespace(id=user), roles=[],
                                has_permission=lambda p: p == module.CORRECT)
    captured = []
    class Repository:
        def __init__(self, session):
            pass
        async def list(self, filters, **kwargs):
            captured.append(filters)
            return [], 0
        async def counts(self, scopes):
            captured.extend(scopes)
            return {scope.view: 0 for scope in scopes}
    monkeypatch.setattr(module, "ReturnRepository", Repository)
    result = await module.list_returns(principal, None, vista=view, **{creator_param: creator})
    assert result == {"items": [], "total": 0, "limit": 10, "offset": 0}
    filters = captured.pop()
    assert filters.created_by == creator
    sql = str(ReturnRepository.view_predicate(filters).compile(
        dialect=postgresql.dialect(), compile_kwargs={"literal_binds": True}))
    assert "APROBADA" in sql
    assert all(status in sql for status in statuses)
    assert "id_usuario_asignado" in sql
    assert str(user) in sql
    await module.counts(principal, None)
    scope = next(scope for scope in captured if scope.view == view)
    assert str(ReturnRepository.view_predicate(scope).compile(
        dialect=postgresql.dialect(), compile_kwargs={"literal_binds": True})) == sql
    session = SimpleNamespace(execute=AsyncMock(
        return_value=SimpleNamespace(mappings=lambda: [])))
    assert await ReturnRepository(session).list(filters, limit=10, offset=0) == ([], 0)
    query = session.execute.call_args.args[0]
    query_sql = str(query.compile(
        dialect=postgresql.dialect(), compile_kwargs={"literal_binds": True}))
    assert sql in query_sql
    assert f"id_usuario_crea = '{creator}'" in query_sql
    assert " AND " in query_sql


@pytest.mark.parametrize("creator_param", ["creada_por", "created_by"])
async def test_facturador_mias_ignores_other_creator(monkeypatch, creator_param):
    from nexora.billing.presentation.http.v1 import returns_router as module
    user, other = uuid4(), uuid4()
    principal = SimpleNamespace(user=SimpleNamespace(id=user), roles=[],
                                has_permission=lambda p: p == module.CREATE)
    captured = []
    class Repository:
        def __init__(self, session):
            pass
        async def list(self, filters, **kwargs):
            captured.append(filters)
            return [], 0
    monkeypatch.setattr(module, "ReturnRepository", Repository)
    result = await module.list_returns(principal, None, vista="mias", **{creator_param: other})
    assert result == {"items": [], "total": 0, "limit": 10, "offset": 0}
    assert captured[0].created_by == user
    sql = str(ReturnRepository.view_predicate(captured[0]).compile(
        dialect=postgresql.dialect(), compile_kwargs={"literal_binds": True}))
    assert "id_usuario_crea" in sql
    assert str(user) in sql
    assert str(other) not in sql
    assert f"id_usuario_crea = '{user}' OR" in sql


async def test_creator_cannot_accept_without_mutation():
    user = uuid4()
    row = SimpleNamespace(id=uuid4(), created_by=user, status="REENVIADA")
    repo = SimpleNamespace(get=AsyncMock(return_value=row), documents=AsyncMock(return_value=[]))
    service = ReturnService(repo, None, storage=None, root=None, max_bytes=1024, now=datetime.now)
    with pytest.raises(ReturnError) as exc:
        await service.accept(row.id, user)
    assert (exc.value.status, exc.value.message) == (
        403, "No puede revisar una devolución que usted registró.")
    assert row.status == "REENVIADA"
    repo.documents.assert_not_awaited()


async def test_other_advisor_cannot_load():
    user = uuid4()
    row = SimpleNamespace(assigned_to=uuid4(), review_status="APROBADA")
    repo = SimpleNamespace(get=AsyncMock(return_value=row))
    service = ReturnService(repo, None, storage=None, root=None, max_bytes=1024, now=datetime.now)
    with pytest.raises(ReturnError) as exc:
        await service._load(uuid4(), user, advisor=True)
    assert (exc.value.status, exc.value.message) == (404, "Devolución no encontrada.")


@pytest.mark.parametrize("permissions,views", [
    ({"facturacion.devoluciones.crear"}, {"creadas", "mias", "gestionadas"}),
    ({"facturacion.devoluciones.preauditar"}, {"creadas", "mias", "gestionadas"}),
    ({"facturacion.devoluciones.gestionar"}, {"creadas", "mias", "gestionadas"}),
    ({"facturacion.devoluciones.corregir"}, {"mias", "gestionadas"}),
])
def test_permission_based_views(permissions, views):
    from nexora.billing.presentation.http.v1.returns_router import _allowed_views
    principal = SimpleNamespace(roles=[], has_permission=lambda p: p in permissions)
    assert _allowed_views(principal) == views


@pytest.mark.parametrize("method,args", [
    ("detail", ()), ("history", ()), ("folder_documents", ()),
])
async def test_advisor_read_entry_points_reject_other_assignment(method, args):
    user = uuid4()
    row = SimpleNamespace(assigned_to=uuid4(), review_status="APROBADA")
    repo = SimpleNamespace(get=AsyncMock(return_value=row))
    service = ReturnService(repo, None, storage=None, root=None, max_bytes=1024, now=datetime.now)
    with pytest.raises(ReturnError) as exc:
        await getattr(service, method)(uuid4(), user, *args, advisor=True)
    assert (exc.value.status, exc.value.message) == (404, "Devolución no encontrada.")


@pytest.mark.parametrize("auxiliar", [True, False])
async def test_counts_scopes_match_principal(monkeypatch, auxiliar):
    from nexora.billing.presentation.http.v1 import returns_router as module
    user = uuid4()
    permission = module.CREATE if auxiliar else module.CORRECT
    principal = SimpleNamespace(user=SimpleNamespace(id=user), roles=[],
                                has_permission=lambda p: p == permission)
    captured = []
    class Repository:
        def __init__(self, session):
            pass
        async def counts(self, scopes):
            captured.extend(scopes)
            return {scope.view: 0 for scope in scopes}
    monkeypatch.setattr(module, "ReturnRepository", Repository)
    result = await module.counts(principal, None)
    assert set(result) == module._allowed_views(principal)
    for scope in captured:
        assert scope.created_by == (user if auxiliar and scope.view == "mias" else None)
        assert scope.only_assigned_to == (None if auxiliar else user)


@pytest.mark.parametrize("status", ["REENVIADA", "ACEPTADA", "CERRADA"])
async def test_start_management_wrong_state_does_not_mutate(status):
    user = uuid4()
    row = SimpleNamespace(id=uuid4(), assigned_to=user, review_status="APROBADA", status=status)
    repo = SimpleNamespace(get=AsyncMock(return_value=row), event=Mock(),
                           realtime=AsyncMock(), flush=AsyncMock())
    service = ReturnService(repo, None, storage=None, root=None, max_bytes=1024, now=datetime.now)
    with pytest.raises(ReturnError) as exc:
        await service.start_management(row.id, user)
    assert (exc.value.status, exc.value.message) == (
        409, "La devolución ya fue reenviada o finalizada.")
    assert row.status == status
    repo.event.assert_not_called()
    repo.realtime.assert_not_awaited()
    repo.flush.assert_not_awaited()
