"""HTTP contracts for individual exceptions, without a database."""

from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from nexora.bootstrap.app import _register_error_handlers
from nexora.identity_access.application.dto.auth import AuthenticatedPrincipal, UserView
from nexora.identity_access.application.ports.repositories import AccessSources
from nexora.identity_access.application.use_cases.administration import UserPermissionAdministration
from nexora.identity_access.presentation.http.v1.dependencies.auth import (
    get_unrestricted_principal,
    get_user_permission_administration,
)
from nexora.identity_access.presentation.http.v1.routers.users import router


@pytest.fixture
async def context():
    user_id, permission_id = uuid4(), uuid4()
    repo, tx, access = AsyncMock(), AsyncMock(), AsyncMock()
    repo.get_user.return_value = SimpleNamespace(id=user_id)
    repo.get_permission.return_value = SimpleNamespace(id=permission_id, code="custom.view")
    repo.role_codes_by_user.return_value = {}
    stored = {}

    async def put(uid, pid, kind, assigned_by):
        stored[pid] = ("custom.view", kind)

    async def delete(uid, pid):
        return stored.pop(pid, None) is not None

    async def listing(uid):
        return list(stored.values())

    repo.set_user_permission.side_effect = put
    repo.delete_user_permission.side_effect = delete
    repo.list_user_permissions.side_effect = listing
    access.access_sources.return_value = AccessSources(
        role_codes=("CUSTOM",),
        role_permissions=frozenset({"role.view", "blocked.view"}),
        granted=frozenset({"custom.view"}),
        revoked=frozenset({"blocked.view"}),
    )
    actor = AuthenticatedPrincipal(
        user=UserView(uuid4(), "actor", "actor@example.test", "Actor"),
        session_id=uuid4(),
        permissions=frozenset(
            {"identity.users.view", "identity.users.assign_permissions", "custom.view"}
        ),
    )
    app = FastAPI()
    _register_error_handlers(app)
    app.include_router(router, prefix="/api/v1")
    app.dependency_overrides[get_unrestricted_principal] = lambda: actor
    app.dependency_overrides[get_user_permission_administration] = lambda: (
        UserPermissionAdministration(
            repository=repo,
            transaction=tx,
            access=access,
        )
    )
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        yield SimpleNamespace(
            client=client,
            repo=repo,
            tx=tx,
            stored=stored,
            app=app,
            actor=actor,
            path=f"/api/v1/users/{user_id}",
            pid=permission_id,
        )


async def test_upsert_list_delete_and_effective(context):
    c = context
    for kind in ("otorgado", "otorgado", "revocado"):
        response = await c.client.put(f"{c.path}/permissions/{c.pid}", json={"tipo": kind})
        assert response.status_code == 200
        assert response.json() == {"permiso": "custom.view", "tipo": kind}
        response = await c.client.get(f"{c.path}/permissions")
        assert response.status_code == 200
        assert response.json() == [{"permiso": "custom.view", "tipo": kind}]
    response = await c.client.get(f"{c.path}/effective-permissions")
    assert response.status_code == 200
    assert response.json() == {"roles": ["CUSTOM"], "permisos": ["custom.view", "role.view"]}
    response = await c.client.delete(f"{c.path}/permissions/{c.pid}")
    assert response.status_code == 204
    assert response.content == b""
    assert (await c.client.get(f"{c.path}/permissions")).json() == []
    c.repo.add_role.assert_not_awaited()


@pytest.mark.parametrize(
    "resource,message",
    [("get_user", "Usuario no encontrado"), ("get_permission", "Permiso no encontrado")],
)
@pytest.mark.parametrize("method", ["PUT", "DELETE"])
async def test_unknown_resource_is_404_and_unchanged(context, resource, message, method):
    c = context
    getattr(c.repo, resource).return_value = None
    response = await c.client.request(
        method,
        f"{c.path}/permissions/{c.pid}",
        json={"tipo": "otorgado"} if method == "PUT" else None,
    )
    assert response.status_code == 404
    assert response.json() == {"detail": message}
    assert c.stored == {}
    c.tx.commit.assert_not_awaited()


@pytest.mark.parametrize("endpoint", ["permissions", "effective-permissions"])
async def test_unknown_user_read(context, endpoint):
    context.repo.get_user.return_value = None
    response = await context.client.get(f"{context.path}/{endpoint}")
    assert response.status_code == 404
    assert response.json() == {"detail": "Usuario no encontrado"}
    assert context.stored == {}


async def test_invalid_kind_is_422_and_unchanged(context):
    c = context
    response = await c.client.put(f"{c.path}/permissions/{c.pid}", json={"tipo": "invalid"})
    assert response.status_code == 422
    assert response.json() == {
        "detail": [
            {
                "type": "literal_error",
                "loc": ["body", "tipo"],
                "msg": "Input should be 'otorgado' or 'revocado'",
            }
        ]
    }
    assert c.stored == {}
    c.tx.commit.assert_not_awaited()


@pytest.mark.parametrize("admin", [False, True])
async def test_delegation_grant_only(context, admin):
    c = context
    actor = AuthenticatedPrincipal(
        user=c.actor.user,
        session_id=c.actor.session_id,
        roles=("ADMINISTRADOR",) if admin else (),
        permissions=frozenset({"identity.users.view", "identity.users.assign_permissions"}),
    )
    c.app.dependency_overrides[get_unrestricted_principal] = lambda: actor
    response = await c.client.put(f"{c.path}/permissions/{c.pid}", json={"tipo": "otorgado"})
    assert response.status_code == (200 if admin else 403)
    assert response.json() == (
        {"permiso": "custom.view", "tipo": "otorgado"}
        if admin
        else {"detail": "No tiene permisos para ejecutar esta operacion"}
    )
    if not admin:
        assert c.stored == {}
        c.tx.commit.assert_not_awaited()
    response = await c.client.put(f"{c.path}/permissions/{c.pid}", json={"tipo": "revocado"})
    assert response.status_code == 200
    assert response.json() == {"permiso": "custom.view", "tipo": "revocado"}


@pytest.mark.parametrize(
    "method,endpoint",
    [
        ("GET", "permissions"),
        ("GET", "effective-permissions"),
        ("PUT", "permissions/{pid}"),
        ("DELETE", "permissions/{pid}"),
    ],
)
async def test_endpoint_permission_required(context, method, endpoint):
    c = context
    actor = AuthenticatedPrincipal(user=c.actor.user, session_id=c.actor.session_id)
    c.app.dependency_overrides[get_unrestricted_principal] = lambda: actor
    response = await c.client.request(
        method,
        f"{c.path}/{endpoint.format(pid=c.pid)}",
        json={"tipo": "otorgado"} if method == "PUT" else None,
    )
    assert response.status_code == 403
    assert response.json() == {"detail": "No tiene permisos para ejecutar esta operacion"}
    assert c.stored == {}
    c.tx.commit.assert_not_awaited()


@pytest.mark.parametrize("admin_actor", [False, True])
@pytest.mark.parametrize("method", ["PUT", "DELETE"])
async def test_only_administrators_can_change_exceptions_of_an_administrator(
    context, method, admin_actor
):
    c = context
    user_id = c.repo.get_user.return_value.id
    c.repo.role_codes_by_user.return_value = {user_id: ("ADMINISTRADOR",)}
    c.stored[c.pid] = ("custom.view", "otorgado")
    c.actor = AuthenticatedPrincipal(
        user=c.actor.user,
        session_id=c.actor.session_id,
        roles=("ADMINISTRADOR",) if admin_actor else (),
        permissions=frozenset({"identity.users.assign_permissions", "custom.view"}),
    )
    c.app.dependency_overrides[get_unrestricted_principal] = lambda: c.actor
    url = f"{c.path}/permissions/{c.pid}"
    kwargs = {"json": {"tipo": "revocado"}} if method == "PUT" else {}

    response = await c.client.request(method, url, **kwargs)

    if admin_actor:
        assert response.status_code in (200, 204)
        return
    assert response.status_code == 403
    assert c.stored == {c.pid: ("custom.view", "otorgado")}
    c.tx.commit.assert_not_awaited()


async def test_deleting_revocation_cannot_restore_permission_actor_lacks(context):
    c = context
    actor = AuthenticatedPrincipal(
        user=c.actor.user,
        session_id=c.actor.session_id,
        permissions=frozenset({"identity.users.assign_permissions"}),
    )
    c.app.dependency_overrides[get_unrestricted_principal] = lambda: actor
    c.stored[c.pid] = ("custom.view", "revocado")
    before = dict(c.stored)

    response = await c.client.delete(f"{c.path}/permissions/{c.pid}")

    assert response.status_code == 403
    assert response.json() == {"detail": "No tiene permisos para ejecutar esta operacion"}
    assert c.stored == before
    c.tx.commit.assert_not_awaited()


async def test_deleting_a_grant_never_needs_the_permission_itself(context):
    c = context
    actor = AuthenticatedPrincipal(
        user=c.actor.user,
        session_id=c.actor.session_id,
        permissions=frozenset({"identity.users.assign_permissions"}),
    )
    c.app.dependency_overrides[get_unrestricted_principal] = lambda: actor
    c.stored[c.pid] = ("custom.view", "otorgado")

    response = await c.client.delete(f"{c.path}/permissions/{c.pid}")

    assert response.status_code == 204
    assert c.stored == {}
