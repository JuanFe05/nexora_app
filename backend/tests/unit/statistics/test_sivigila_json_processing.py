"""Processing through the authenticated public API, using synthetic records only."""
import asyncio
import json
from typing import Any
from uuid import uuid4

import pytest
from tests.unit.statistics.test_sivigila_json import AUTH, BASE, document, send

pytest_plugins = ["tests.unit.statistics.test_sivigila_json"]


def test_tables_preserve_values_and_export(http: Any) -> None:
    client, auth = http
    assert client.get(f"{BASE}/datos", headers=AUTH).status_code == 404
    payload = document(usuarios=[{
        "consecutivo": "01", "numDocumentoIdentificacion": "001", "extra": None,
        "servicios": {"consultas": [{"codigo": "0002", "nested": {"a": 1}}],
                      "procedimientos": [{"valor": 2}], "otros": []},
    }, {"late": "x"}])
    assert send(client, "subsidiado", payload).status_code == 200
    response = client.get(f"{BASE}/datos", headers=AUTH)
    assert response.status_code == 200
    assert response.headers["Cache-Control"] == "no-store"
    tables = response.json()
    assert list(tables["totales"].values()) == [1, 2, 1, 1]
    assert [c["id"] for c in tables["usuarios"]["columns"]] == [
        "consecutivo", "numDocumentoIdentificacion", "extra", "late", "tipoRegimen",
    ]
    row = tables["consultas"]["rows"][0]
    assert row["usuario_consecutivo"] == "01"
    assert row["numDocumentoUsuario"] == "001"
    assert row["codigo"] == "0002"
    assert json.loads(row["nested"]) == {"a": 1}
    assert tables["usuarios"]["rows"][0]["extra"] is None
    for fmt in ("csv", "xlsx"):
        export = client.get(
            f"{BASE}/export", headers=AUTH,
            params={"tabla": "consultas", "formato": fmt, "columnas": "codigo:text"},
        )
        assert export.status_code == 200
        assert export.headers["Cache-Control"] == "no-store"
        if fmt == "csv":
            assert "0002" in export.text
    assert client.get(f"{BASE}/datos", headers=AUTH).status_code == 200
    auth.permissions = frozenset()
    assert client.get(f"{BASE}/datos", headers=AUTH).status_code == 403


@pytest.mark.parametrize("services", [[], "bad", {"consultas": {}}, {"procedimientos": [1]}])
def test_invalid_services_leave_tables_intact(http: Any, services: Any) -> None:
    client, _ = http
    assert send(client, "subsidiado", document()).status_code == 200
    before = client.get(f"{BASE}/datos", headers=AUTH).json()
    rejected = send(client, "subsidiado", document("NEW", usuarios=[{"servicios": services}]))
    assert rejected.status_code == 422
    assert client.get(f"{BASE}/datos", headers=AUTH).json() == before


@pytest.mark.parametrize("services", [None, {}, {"consultas": None, "procedimientos": None}])
def test_optional_services_are_empty(http: Any, services: Any) -> None:
    client, _ = http
    response = send(client, "subsidiado", document(usuarios=[{"servicios": services}]))
    assert response.status_code == 200
    result = client.get(f"{BASE}/datos", headers=AUTH)
    assert result.status_code == 200
    assert result.json()["consultas"]["rows"] == []
    assert result.json()["procedimientos"]["rows"] == []


@pytest.mark.parametrize(
    ("where", "key"),
    [
        ("root", "tipoRegimen"),
        ("user", "archivoOrigen"),
        ("consultas", "tipoRegimen"),
        ("consultas", "numFactura"),
        ("procedimientos", "numDocumentoUsuario"),
    ],
)
def test_source_keys_cannot_override_regime_or_patient(http: Any, where: str, key: str) -> None:
    client, _ = http
    assert send(client, "subsidiado", document()).status_code == 200
    before = client.get(f"{BASE}/datos", headers=AUTH).content
    user: dict[str, Any] = {"consecutivo": "01"}
    extra: dict[str, Any] = {}
    if where == "root":
        extra[key] = "x"
    elif where == "user":
        user[key] = "x"
    else:
        user["servicios"] = {where: [{key: "x"}]}

    response = send(client, "subsidiado", document("F2", usuarios=[user], **extra))

    assert response.status_code == 422
    assert response.json() == {"detail": f"El archivo usa un campo reservado: «{key}»."}
    assert client.get(f"{BASE}/datos", headers=AUTH).content == before


@pytest.mark.parametrize("table,code", [("consultas", "codConsulta"),
                                       ("procedimientos", "codProcedimiento")])
def test_derived_fields_use_parent_and_preserve_source(http: Any, table: str, code: str) -> None:
    client, _ = http
    item = {code: "0007", "fechaInicioAtencion": "2026-01-09 12:34",
            "numDocumentoIdentificacion": "SERVICE", "valor": 1.25}
    payload = document(usuarios=[{
        "numDocumentoIdentificacion": "001", "tipoDocumentoIdentificacion": "CC",
        "consecutivo": "02", "servicios": {table: [item]},
    }])
    assert send(client, "subsidiado", payload, "source.json").status_code == 200
    data = client.get(f"{BASE}/datos", headers=AUTH).json()
    row = data[table]["rows"][0]
    assert row == item | {
        "tipoRegimen": "Subsidiado", "numFactura": "F1",
        "usuario_consecutivo": "02", "usuario_tipoDocumentoIdentificacion": "CC",
        "numDocumentoUsuario": "001", "numDocumentoIdObligado": "900",
        "diaAtencion": "09", "mesAtencion": "ENERO", "CUPS_ID_DIA_MES": "000700109ENERO",
    }
    for other in ("transaccion", "usuarios"):
        assert "diaAtencion" not in data[other]["rows"][0]
        assert "regimen" not in data[other]["rows"][0]


@pytest.mark.parametrize("where", ["root", "user", "consultas", "procedimientos"])
@pytest.mark.parametrize("key", ["tipoRegimen", "archivoOrigen", "numDocumentoUsuario",
                                 "diaAtencion", "mesAtencion", "CUPS_ID_DIA_MES"])
def test_all_reserved_keys_reject_atomically(http: Any, where: str, key: str) -> None:
    test_source_keys_cannot_override_regime_or_patient(http, where, key)


@pytest.mark.parametrize("where", ["user", "consultas", "procedimientos"])
def test_obligated_document_reserved_except_required_root(http: Any, where: str) -> None:
    test_source_keys_cannot_override_regime_or_patient(http, where, "numDocumentoIdObligado")


def test_consolidation_replace_clear_and_isolation(http: Any) -> None:
    client, auth = http
    imported = send(client, "contributivo", document("C", usuarios=[{"late": 2}]), "c.json")
    assert imported.status_code == 200
    assert send(client, "subsidiado", document("S"), "s.json").status_code == 200
    data = client.get(f"{BASE}/datos", headers=AUTH).json()
    assert data["totales"] == {"transaccion": 2, "usuarios": 2, "consultas": 0, "procedimientos": 0}
    assert [r["tipoRegimen"] for r in data["usuarios"]["rows"]] == ["Subsidiado", "Contributivo"]
    assert [c["id"] for c in data["usuarios"]["columns"]] == [
        "a", "tipoRegimen", "late",
    ]
    assert data["archivos"]["subsidiado"]["nombre"] == "s.json"
    assert data["archivos"]["contributivo"]["nombre"] == "c.json"
    assert send(client, "subsidiado", document("NEW", usuarios=[{}, {}])).status_code == 200
    changed = client.get(f"{BASE}/datos", headers=AUTH).json()
    assert changed["totales"]["usuarios"] == 3
    assert data["regimenes"] == {"subsidiado": 2, "contributivo": 2}
    assert changed["regimenes"] == {"subsidiado": 3, "contributivo": 2}
    assert changed["usuarios"]["rows"][-1] == data["usuarios"]["rows"][-1]
    owner = auth.user_id
    auth.user_id = uuid4()
    assert client.delete(BASE, headers=AUTH).status_code == 204
    auth.user_id = owner
    assert client.get(f"{BASE}/datos", headers=AUTH).json() == changed
    cleared = client.delete(BASE, headers=AUTH)
    assert cleared.status_code == 204
    assert cleared.content == b""
    assert cleared.headers["Cache-Control"] == "no-store"
    assert client.get(BASE, headers=AUTH).json() == {"subsidiado": None, "contributivo": None}
    assert client.get(f"{BASE}/datos", headers=AUTH).status_code == 404


@pytest.mark.parametrize(
    "columns", [None, ["missing:text"], ["archivoOrigen:text"], ["a:number"], ["a:text", "a:text"]]
)
def test_export_column_validation(http: Any, columns: Any) -> None:
    client, _ = http
    assert send(client, "subsidiado", document()).status_code == 200
    params = [("tabla", "usuarios"), ("formato", "csv")]
    params += [("columnas", value) for value in columns or []]
    assert client.get(f"{BASE}/export", headers=AUTH, params=params).status_code == 422


@pytest.mark.parametrize("method,path", [("get", "/datos"), ("get", "/export"), ("delete", "")])
def test_consolidated_permission_gate(http: Any, method: str, path: str) -> None:
    client, auth = http
    request = getattr(client, method)
    assert request(BASE + path).status_code == 401
    auth.permissions = frozenset()
    assert request(BASE + path, headers=AUTH).status_code == 403


async def test_expiration_removes_only_one_regime_from_consolidation() -> None:
    from nexora.statistics.application.sivigila_json import SivigilaJsonStore

    store = SivigilaJsonStore(ttl=0.2)
    try:
        await store.load("u", "subsidiado", "s.json", document("S"))
        await asyncio.sleep(0.15)
        await store.load("u", "contributivo", "c.json", document("C"))
        await asyncio.sleep(0.1)
        data = store.data("u")
        assert data is not None
        assert data["totales"]["transaccion"] == 1
        assert data["archivos"]["subsidiado"] is None
        assert data["regimenes"] == {"subsidiado": 0, "contributivo": 2}
        assert data["transaccion"]["rows"][0]["tipoRegimen"] == "Contributivo"
    finally:
        await store.aclose()


@pytest.mark.parametrize("regime,label", [("subsidiado", "Subsidiado"),
                                         ("contributivo", "Contributivo")])
def test_layout_and_real_regime_counts(http: Any, regime: str, label: str) -> None:
    import csv
    import io

    from openpyxl import load_workbook

    client, _ = http
    service = {"fechaInicioAtencion": "2026-02-03", "codConsulta": "001",
               "codProcedimiento": "002"}
    user = {"consecutivo": "1", "numDocumentoIdentificacion": "003",
            "tipoDocumentoIdentificacion": "CC",
            "servicios": {"consultas": [service, service | {"late": 4}],
                          "procedimientos": [service]}}
    assert send(client, regime, document(usuarios=[user]), "layout.json").status_code == 200
    response = client.get(f"{BASE}/datos", headers=AUTH)
    assert response.status_code == 200
    result = response.json()
    assert result["regimenes"] == {
        "subsidiado": 5 if regime == "subsidiado" else 0,
        "contributivo": 5 if regime == "contributivo" else 0,
    }
    assert result["totales"] == {
        "transaccion": 1, "usuarios": 1, "consultas": 2, "procedimientos": 1,
    }
    expected = {
        "transaccion": ["numDocumentoIdObligado", "numFactura", "tipoRegimen"],
        "usuarios": [k for k in user if k != "servicios"] + ["tipoRegimen"],
    }
    association = ["numFactura", "usuario_consecutivo",
                   "usuario_tipoDocumentoIdentificacion"]
    derived = ["numDocumentoUsuario", "numDocumentoIdObligado", "diaAtencion",
               "mesAtencion", "tipoRegimen", "CUPS_ID_DIA_MES"]
    for table in ("consultas", "procedimientos"):
        expected[table] = list(service) + (["late"] if table == "consultas" else [])
        expected[table] += association + derived
    for table, columns in expected.items():
        assert [c["id"] for c in result[table]["columns"]] == columns
        for row in result[table]["rows"]:
            assert "archivoOrigen" not in row
            assert row["tipoRegimen"] == label
        for fmt in ("csv", "xlsx"):
            params = [("tabla", table), ("formato", fmt)]
            params += [("columnas", f"{key}:text") for key in columns]
            exported = client.get(f"{BASE}/export", headers=AUTH, params=params)
            assert exported.status_code == 200
            if fmt == "csv":
                header = next(csv.reader(io.StringIO(exported.content.decode("utf-8-sig")),
                                         delimiter=";"))
            else:
                workbook = load_workbook(io.BytesIO(exported.content), read_only=True)
                try:
                    header = list(next(workbook.active.values))
                finally:
                    workbook.close()
            assert header == columns
    assert result["archivos"][regime]["nombre"] == "layout.json"
