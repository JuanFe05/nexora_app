"""Importación de Notificación SIVIGILA JSON: validación, duplicados, aislamiento y permisos."""

import asyncio
import json
from collections.abc import AsyncIterator, Iterator
from contextlib import asynccontextmanager
from dataclasses import replace
from typing import Any
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from tests.unit.statistics.test_router import FakeAuthentication

from nexora.bootstrap.app import _register_error_handlers
from nexora.identity_access.application.dto.auth import AuthenticatedPrincipal
from nexora.identity_access.presentation.http.v1.dependencies.auth import (
    get_authenticate_use_case,
    get_container,
)
from nexora.statistics.application import sivigila_json
from nexora.statistics.application.sivigila_json import DuplicateImport, SivigilaJsonStore
from nexora.statistics.domain.filters import InvalidReportFilter
from nexora.statistics.presentation.http.v1.sivigila_json_router import (
    PERMISSION,
    create_sivigila_json_router,
)

BASE = "/statistics/administrative/sivigila-json"
AUTH = {"Authorization": "Bearer test-token"}
EMPTY = {"subsidiado": None, "contributivo": None}


class StableAuthentication(FakeAuthentication):
    """Same user on every request unless a test changes it."""

    def __init__(self) -> None:
        self.user_id = uuid4()

    async def execute(self, token: str) -> AuthenticatedPrincipal:
        principal = await super().execute(token)
        return replace(principal, user=replace(principal.user, id=self.user_id))


def document(factura: str = "F1", **overrides: Any) -> bytes:
    data = {"numDocumentoIdObligado": "900", "numFactura": factura, "usuarios": [{"a": 1}]}
    return json.dumps(data | overrides).encode()


@pytest.fixture
def http() -> Iterator[tuple[TestClient, StableAuthentication]]:
    store = SivigilaJsonStore()
    auth = StableAuthentication()
    auth.permissions = frozenset({PERMISSION})

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        yield
        await store.aclose()

    app = FastAPI(lifespan=lifespan)
    _register_error_handlers(app)
    app.include_router(create_sivigila_json_router(provider=lambda: store))
    app.dependency_overrides[get_container] = lambda: None
    app.dependency_overrides[get_authenticate_use_case] = lambda: auth
    with TestClient(app) as client:
        yield client, auth


def send(client: TestClient, regime: str, content: bytes, name: str = "a.json") -> Any:
    return client.post(
        f"{BASE}/{regime}", params={"nombre": name}, content=content,
        headers=AUTH | {"Content-Type": "application/json"},
    )


def state(client: TestClient) -> Any:
    return client.get(BASE, headers=AUTH).json()


def test_imports_each_regime_independently_and_keeps_status(http: Any) -> None:
    client, _ = http
    assert state(client) == EMPTY
    content = b"\xef\xbb\xbf" + document("SF1", usuarios=[{}, {}])
    response = send(client, "subsidiado", content, "SF1.json")
    assert response.status_code == 200
    body = response.json()
    assert body | {"importado_en": "", "expira_en": ""} == {
        "nombre": "SF1.json", "tamano": len(content), "num_documento_id_obligado": "900",
        "num_factura": "SF1", "total_usuarios": 2, "importado_en": "", "expira_en": "",
    }
    assert state(client) == {"subsidiado": body, "contributivo": None}


@pytest.mark.parametrize(
    ("content", "name", "detail"),
    [
        (b"{", "a.json", "JSON válido"),
        (b"\xff\xfe", "a.json", "JSON válido"),
        (b'{"x": NaN}', "a.json", "JSON válido"),
        (b"[" * 100_000, "a.json", "JSON válido"),
        (b"[]", "a.json", "estructura"),
        (b'{"numFactura": "1", "usuarios": [{}]}', "a.json", "numDocumentoIdObligado"),
        (document(numFactura=" "), "a.json", "numFactura"),
        (document(usuarios=[]), "a.json", "usuarios"),
        (document(usuarios=[1]), "a.json", "usuarios"),
        (document(), "a.txt", ".json"),
        (b"", "a.json", "vacío"),
    ],
)
def test_rejects_invalid_content_and_keeps_previous_import(
    http: Any, content: bytes, name: str, detail: str
) -> None:
    client, _ = http
    previous = send(client, "subsidiado", document("OK")).json()
    response = send(client, "subsidiado", content, name)
    assert response.status_code == 422
    assert detail in response.json()["detail"]
    assert state(client) == {"subsidiado": previous, "contributivo": None}


def test_rejects_duplicate_content_in_either_regime(http: Any) -> None:
    client, _ = http
    assert send(client, "subsidiado", document()).status_code == 200
    for regime in ("subsidiado", "contributivo"):
        response = send(client, regime, document(), "otro.json")
        assert response.status_code == 409
        assert "ya fue importado" in response.json()["detail"]
    assert state(client)["contributivo"] is None
    # A different file replaces the same regime and frees the previous content.
    assert send(client, "subsidiado", document("F2")).status_code == 200
    assert send(client, "contributivo", document()).status_code == 200


def test_rejects_oversized_upload_and_unknown_regime(
    http: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    client, _ = http
    monkeypatch.setattr(sivigila_json, "MAX_UPLOAD_BYTES", 10)
    assert send(client, "subsidiado", document()).status_code == 413
    assert send(client, "otro", document()).status_code == 422
    assert state(client) == EMPTY


def test_imports_are_private_to_each_user(http: Any) -> None:
    client, auth = http
    assert send(client, "subsidiado", document()).status_code == 200
    auth.user_id = uuid4()
    assert state(client) == EMPTY


def test_requires_own_permission(http: Any) -> None:
    client, auth = http
    auth.permissions = frozenset({"statistics.administrative.sivigila.view"})
    assert client.get(BASE, headers=AUTH).status_code == 403
    assert send(client, "subsidiado", document()).status_code == 403
    assert client.get(BASE).status_code == 401


async def test_store_expires_and_bounds_entries() -> None:
    store = SivigilaJsonStore(ttl=0.05, max_entries=1)
    await store.load("u1", "subsidiado", "a.json", document("A"))
    assert store.content("u1", "subsidiado") == document("A")
    await store.load("u2", "subsidiado", "b.json", document("B"))
    assert store.status("u1")["subsidiado"] is None
    await asyncio.sleep(0.2)
    assert store.status("u2")["subsidiado"] is None
    assert store.content("u2", "subsidiado") is None
    await store.aclose()


def test_private_payload_and_cross_user_duplicate_scope(http: Any) -> None:
    client, auth = http
    owner = auth.user_id
    payload = document(usuarios=[{"patient": "SYNTHETIC_PRIVATE_SENTINEL"}])
    first = send(client, "subsidiado", payload)
    assert first.status_code == 200
    assert "SYNTHETIC_PRIVATE_SENTINEL" not in first.text
    assert "SYNTHETIC_PRIVATE_SENTINEL" not in client.get(BASE, headers=AUTH).text

    auth.user_id = uuid4()
    assert state(client) == EMPTY
    assert send(client, "contributivo", payload).status_code == 200
    auth.user_id = owner
    before = state(client)
    duplicate = send(client, "contributivo", payload, "renamed.json")
    assert duplicate.status_code == 409
    assert duplicate.json() == {"detail": "Este archivo ya fue importado en Régimen Subsidiado."}
    assert state(client) == before


async def test_default_store_keeps_sixteen_entries_and_rejections_keep_bytes() -> None:
    store = SivigilaJsonStore()
    payload = document("ORIGINAL")
    try:
        await store.load("owner", "subsidiado", "original.json", payload)
        for name, content, error in [
            ("bad.json", b"{", InvalidReportFilter),
            ("copy.json", payload, DuplicateImport),
        ]:
            with pytest.raises(error):
                await store.load("owner", "subsidiado", name, content)
            assert store.content("owner", "subsidiado") == payload
        for index in range(15):
            await store.load(f"user-{index}", "subsidiado", "a.json", document(str(index)))
        assert store.content("owner", "subsidiado") == payload
        await store.load("seventeenth", "subsidiado", "a.json", document("17"))
        assert store.content("owner", "subsidiado") is None
    finally:
        await store.aclose()
