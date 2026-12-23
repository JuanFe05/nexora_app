"""Billing HTTP contract without starting PostgreSQL or the application lifespan."""

from collections.abc import Iterator
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr

from nexora.bootstrap.app import create_app
from nexora.bootstrap.settings import Settings
from nexora.identity_access.application.dto.auth import AuthenticatedPrincipal, UserView
from nexora.identity_access.presentation.http.v1.dependencies.auth import (
    get_authenticate_use_case,
    get_db_session,
)

CATALOG = "/test-api/billing/catalogs/empresas"
RUNS = "/test-api/billing/sync/runs"
CATALOG_PERMISSION = "facturacion.catalogos.empresas.ver"
SYNC_PERMISSION = "facturacion.sincronizacion.ver"
TOKEN = {"Authorization": "Bearer test-token"}


class FakeAuthentication:
    permissions: frozenset[str] = frozenset({CATALOG_PERMISSION, SYNC_PERMISSION})

    async def execute(self, token: str) -> AuthenticatedPrincipal:
        assert token == "test-token"
        return AuthenticatedPrincipal(
            user=UserView(uuid4(), "reader", "reader@example.test", "Billing Reader"),
            session_id=uuid4(),
            roles=(),
            permissions=self.permissions,
        )


class EmptySession:
    def __init__(self) -> None:
        self.calls = []

    async def execute(self, statement):
        assert statement.is_select
        self.calls.append(statement)
        return SimpleNamespace(scalar_one=lambda: 0, mappings=lambda: [])


@pytest.fixture
def http() -> Iterator[tuple[TestClient, FakeAuthentication, EmptySession]]:
    app = create_app(
        Settings(
            _env_file=None,
            environment="testing",
            api_prefix="/test-api",
            database_url="postgresql+psycopg://test:test@localhost/test",
            jwt_secret=SecretStr("test-secret-at-least-32-characters"),
        )
    )
    authentication = FakeAuthentication()
    session = EmptySession()
    app.dependency_overrides[get_authenticate_use_case] = lambda: authentication
    app.dependency_overrides[get_db_session] = lambda: session
    client = TestClient(app, base_url="http://testserver")
    try:
        yield client, authentication, session
    finally:
        client.close()


@pytest.mark.parametrize(
    ("path", "other_permission"), [(CATALOG, SYNC_PERMISSION), (RUNS, CATALOG_PERMISSION)]
)
def test_route_requires_its_own_permission(http, path, other_permission):
    client, authentication, session = http
    response = client.get(path)
    assert response.status_code == 401
    assert response.json() == {"detail": "Falta el encabezado Authorization: Bearer"}
    authentication.permissions = frozenset({other_permission, "facturacion.sync.manual"})
    response = client.get(path, headers=TOKEN)
    assert response.status_code == 403
    assert response.json() == {"detail": "No tiene permisos para ejecutar esta operacion"}
    assert session.calls == []


@pytest.mark.parametrize("path", [CATALOG, RUNS])
@pytest.mark.parametrize(("param", "value"), [("limit", 0), ("limit", 201), ("offset", -1)])
def test_invalid_pagination_does_not_query_billing(http, path, param, value):
    client, _, session = http
    response = client.get(path, params={param: value}, headers=TOKEN)
    assert response.status_code == 422
    assert [error["loc"] for error in response.json()["detail"]] == [["query", param]]
    assert session.calls == []


def test_unknown_catalog_does_not_query_billing(http):
    client, _, session = http
    response = client.get(CATALOG.replace("empresas", "desconocido"), headers=TOKEN)
    assert response.status_code == 404
    assert response.json() == {"detail": "Catálogo de facturación no encontrado"}
    assert session.calls == []


@pytest.mark.parametrize("path", [CATALOG, RUNS])
@pytest.mark.parametrize("params", [{}, {"limit": 1, "offset": 1}, {"limit": 200}])
def test_empty_page(http, path, params):
    client, _, _ = http
    response = client.get(path, params=params, headers=TOKEN)
    assert response.status_code == 200
    assert response.json() == {
        "items": [],
        "total": 0,
        "limit": params.get("limit", 50),
        "offset": params.get("offset", 0),
    }


def test_openapi_lists_protected_operations_with_typed_responses(http):
    client, _, _ = http
    schema = client.get("/openapi.json").json()
    # Storage, supports and returns have their own routers and integration tests.
    own = ("/billing/storage", "/billing/supports", "/billing/returns")
    paths = {
        path: operations
        for path, operations in schema["paths"].items()
        if "/billing/" in path and not any(part in path for part in own)
    }
    catalog_path = CATALOG.replace("empresas", "{catalog}")
    assert {path: set(operations) for path, operations in paths.items()} == {
        catalog_path: {"get", "post"},
        f"{catalog_path}/export": {"get"},
        f"{catalog_path}/{{item_id}}": {"put", "delete"},
        RUNS: {"get", "post"},
        f"{RUNS}/{{run_id}}": {"get"},
        "/test-api/billing/sync/schedule": {"get"},
    }
    for operations in paths.values():
        for method, operation in operations.items():
            assert operation["security"] == [{"HTTPBearer": []}]
            success = {"post": "202", "delete": "204"}.get(method, "200")
            if method == "delete" or operation["operationId"].startswith("export_catalog"):
                assert success in operation["responses"]  # no JSON body (204 or file stream)
                continue
            if operation["operationId"].startswith("create_own"):
                success = "201"
            assert (
                "$ref" in operation["responses"][success]["content"]["application/json"]["schema"]
            )


def test_each_catalog_needs_its_own_view_permission(http):
    client, authentication, _ = http
    authentication.permissions = frozenset({"facturacion.catalogos.admisiones.ver"})
    assert client.get(CATALOG, headers=TOKEN).status_code == 403
    assert client.get(CATALOG.replace("empresas", "admisiones"), headers=TOKEN).status_code == 200
    # Radicador viewers may read the status lookups used by their filters, not other catalogs.
    assert client.get(CATALOG.replace("empresas", "estados-origen"), headers=TOKEN).status_code == 200
    assert client.get(CATALOG.replace("empresas", "pacientes"), headers=TOKEN).status_code == 403


def test_managing_an_own_catalog_needs_its_own_permission(http):
    client, authentication, _ = http
    url = CATALOG.replace("empresas", "estados-gestion")
    body = {"codigo": "X", "nombre": "X", "descripcion": None, "activo": True}
    authentication.permissions = frozenset({"facturacion.catalogos.motivos_devoluciones.gestionar"})
    response = client.post(url, json=body, headers=TOKEN)
    assert response.status_code == 403
