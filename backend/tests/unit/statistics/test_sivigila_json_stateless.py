"""Notificación SIVIGILA JSON sin estado: procesa y exporta sin conservar nada."""

import copy
import csv
import io
import json
from collections.abc import Iterator
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from tests.unit.statistics.test_router import FakeAuthentication

from nexora.bootstrap.app import _register_error_handlers
from nexora.identity_access.presentation.http.v1.dependencies.auth import get_authenticate_use_case
from nexora.statistics.application import sivigila_json
from nexora.statistics.presentation.http.v1.sivigila_json_router import PERMISSION, router

BASE = "/statistics/administrative/sivigila-json"
AUTH = {"Authorization": "Bearer test-token"}
TABLES = ("transaccion", "usuarios", "consultas", "procedimientos")


def document(factura: str = "F1", **overrides: Any) -> dict[str, Any]:
    data: dict[str, Any] = {
        "numDocumentoIdObligado": "900",
        "numFactura": factura,
        "tipoNota": None,
        "numNota": None,
        "usuarios": [{
            "tipoDocumentoIdentificacion": "CC",
            "numDocumentoIdentificacion": "0012",
            "consecutivo": 1,
            "servicios": {
                "consultas": [{
                    "codConsulta": "890201",
                    "fechaInicioAtencion": "2025-03-05 08:30",
                    "vrServicio": 1000,
                    "numDocumentoIdentificacion": "SERVICIO-NO-USAR",
                }],
                "procedimientos": [{
                    "codProcedimiento": "0002",
                    "fechaInicioAtencion": "2025-01-20 10:00",
                    "vrServicio": 2000,
                }],
            },
        }],
    }
    data.update(overrides)
    return data


def raw(data: dict[str, Any]) -> bytes:
    return json.dumps(data, ensure_ascii=False).encode("utf-8")


@pytest.fixture
def http() -> Iterator[tuple[TestClient, FakeAuthentication]]:
    auth = FakeAuthentication()
    auth.permissions = frozenset({PERMISSION})
    app = FastAPI()
    _register_error_handlers(app)
    app.include_router(router)
    app.dependency_overrides[get_authenticate_use_case] = lambda: auth
    with TestClient(app) as client:
        yield client, auth


def procesar(client: TestClient, regimen: str, content: bytes, nombre: str = "a.json") -> Any:
    return client.post(
        f"{BASE}/procesar", params={"regimen": regimen, "nombre": nombre},
        content=content, headers=AUTH | {"Content-Type": "application/json"},
    )


def test_processes_and_returns_four_tables_with_derived_last(http: Any) -> None:
    client, _ = http
    response = procesar(client, "subsidiado", raw(document()))
    assert response.status_code == 200
    assert response.headers["Cache-Control"] == "no-store"
    body = response.json()
    assert body["regimen"] == "subsidiado"
    assert body["total_usuarios"] == 1
    assert body["num_documento_id_obligado"] == "900"
    tables = body["tablas"]
    expected = [1, 1, 1, 1]
    assert [len(tables[t]["rows"]) for t in TABLES] == expected
    consulta = tables["consultas"]["rows"][0]
    assert consulta["numDocumentoUsuario"] == "0012"
    assert consulta["numDocumentoIdObligado"] == "900"
    assert consulta["diaAtencion"] == "05"
    assert consulta["mesAtencion"] == "MARZO"
    assert consulta["tipoRegimen"] == "Subsidiado"
    assert consulta["CUPS_ID_DIA_MES"] == "890201" + "0012" + "05" + "MARZO"
    assert consulta["numDocumentoIdentificacion"] == "SERVICIO-NO-USAR"
    ids = [column["id"] for column in tables["consultas"]["columns"]]
    assert "archivoOrigen" not in ids
    assert ids[-6:] == ["numDocumentoUsuario", "numDocumentoIdObligado", "diaAtencion",
                        "mesAtencion", "tipoRegimen", "CUPS_ID_DIA_MES"]


def test_rejects_invalid_input_without_partial_result(http: Any) -> None:
    client, _ = http
    bad = copy.deepcopy(document())
    bad["usuarios"][0]["servicios"]["consultas"] = "no es lista"
    response = procesar(client, "contributivo", raw(bad))
    assert response.status_code == 422
    assert "consultas" in response.json()["detail"]
    assert procesar(client, "contributivo", b"{").status_code == 422
    assert procesar(client, "contributivo", raw(document()), "a.txt").status_code == 422


def test_rejects_reserved_source_keys(http: Any) -> None:
    client, _ = http
    bad = copy.deepcopy(document())
    bad["usuarios"][0]["servicios"]["consultas"][0]["tipoRegimen"] = "Contributivo"
    response = procesar(client, "subsidiado", raw(bad))
    assert response.status_code == 422
    assert "tipoRegimen" in response.json()["detail"]


def test_rejects_content_over_limit(http: Any, monkeypatch: pytest.MonkeyPatch) -> None:
    client, _ = http
    monkeypatch.setattr(sivigila_json, "MAX_UPLOAD_BYTES", 10)
    assert procesar(client, "subsidiado", raw(document())).status_code == 413


def test_requires_token_and_permission(http: Any) -> None:
    client, auth = http
    assert client.post(f"{BASE}/procesar", params={"regimen": "subsidiado", "nombre": "a.json"},
                       content=raw(document())).status_code == 401
    auth.permissions = frozenset({"statistics.administrative.sivigila.view"})
    assert procesar(client, "subsidiado", raw(document())).status_code == 403


def test_export_csv_keeps_original_values_and_text_cells(http: Any) -> None:
    client, _ = http
    rows = procesar(client, "subsidiado", raw(document())).json()["tablas"]["procedimientos"]
    columns = [f"{c['id']}:text" for c in rows["columns"]]
    body = {"tabla": "procedimientos", "formato": "csv",
            "columnas": [{"id": c["id"], "type": "text"} for c in rows["columns"]],
            "filas": rows["rows"]}
    response = client.post(f"{BASE}/exportar", json=body, headers=AUTH)
    assert response.status_code == 200
    assert response.headers["Cache-Control"] == "no-store"
    parsed = list(csv.reader(io.StringIO(response.content.decode("utf-8-sig")), delimiter=";"))
    header = parsed[0]
    assert header[0] == rows["columns"][0]["id"] and "CUPS_ID_DIA_MES" in header
    cell = dict(zip(header, parsed[1], strict=True))
    assert cell["codProcedimiento"] == "0002"
    assert cell["tipoRegimen"] == "Subsidiado"
    assert columns  # the request uses the same columns the processing returned


def test_export_xlsx_and_validation(http: Any) -> None:
    client, _ = http
    base = {"tabla": "usuarios", "formato": "xlsx",
            "columnas": [{"id": "consecutivo", "type": "text"}],
            "filas": [{"consecutivo": "01"}, {"consecutivo": None}]}
    response = client.post(f"{BASE}/exportar", json=base, headers=AUTH)
    assert response.status_code == 200
    assert response.content[:2] == b"PK"
    dup_columns = [{"id": "a", "type": "text"}, {"id": "a", "type": "text"}]
    dup = base | {"columnas": dup_columns, "filas": []}
    assert client.post(f"{BASE}/exportar", json=dup, headers=AUTH).status_code == 422
    numero = base | {"columnas": [{"id": "consecutivo", "type": "number"}]}
    assert client.post(f"{BASE}/exportar", json=numero, headers=AUTH).status_code == 422
    extra = base | {"filas": [{"otra": "x"}]}
    assert client.post(f"{BASE}/exportar", json=extra, headers=AUTH).status_code == 422


def test_nothing_persists_between_calls(http: Any) -> None:
    client, _ = http
    assert procesar(client, "subsidiado", raw(document("F1"))).status_code == 200
    # The server keeps no state: there is no status, data or clear route left.
    assert client.get(BASE, headers=AUTH).status_code in (404, 405)
    assert client.get(f"{BASE}/datos", headers=AUTH).status_code in (404, 405)
    assert client.delete(BASE, headers=AUTH).status_code in (404, 405)


@pytest.mark.parametrize("table", ["consultas", "procedimientos"])
def test_empty_principal_diagnosis_becomes_z000_on_import(table: str) -> None:
    base = {"fechaInicioAtencion": "2025-03-05 08:30"}
    items = [
        base | {"codDiagnosticoPrincipal": None},
        base | {"codDiagnosticoPrincipal": ""},
        base | {"codDiagnosticoPrincipal": "   "},
        base,
        base | {"codDiagnosticoPrincipal": "K589", "codDiagnosticoRelacionado1": None},
    ]
    data = document(usuarios=[{"consecutivo": 1, "servicios": {table: items}}])

    result = sivigila_json.process_document(raw(data), "subsidiado", "a.json")

    rows = result["tablas"][table]["rows"]
    assert [row["codDiagnosticoPrincipal"] for row in rows] == ["Z000"] * 4 + ["K589"]
    assert rows[-1]["codDiagnosticoRelacionado1"] is None
