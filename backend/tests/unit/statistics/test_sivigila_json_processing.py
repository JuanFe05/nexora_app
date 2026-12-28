"""Processing through the authenticated public API, using synthetic records only."""
import json
from typing import Any

import pytest
from tests.unit.statistics.test_sivigila_json import AUTH, BASE, document, send

pytest_plugins = ["tests.unit.statistics.test_sivigila_json"]


def test_tables_preserve_values_and_export(http: Any) -> None:
    client, auth = http
    assert client.get(f"{BASE}/subsidiado/datos", headers=AUTH).status_code == 404
    payload = document(usuarios=[{
        "consecutivo": "01", "numDocumentoIdentificacion": "001", "extra": None,
        "servicios": {"consultas": [{"codigo": "0002", "nested": {"a": 1}}],
                      "procedimientos": [{"valor": 2}], "otros": []},
    }, {"late": "x"}])
    assert send(client, "subsidiado", payload).status_code == 200
    response = client.get(f"{BASE}/subsidiado/datos", headers=AUTH)
    assert response.status_code == 200
    assert response.headers["Cache-Control"] == "no-store"
    tables = response.json()
    assert [len(tables[t]["rows"]) for t in tables] == [1, 2, 1, 1]
    assert [c["id"] for c in tables["usuarios"]["columns"]] == [
        "regimen", "consecutivo", "numDocumentoIdentificacion", "extra", "late",
    ]
    row = tables["consultas"]["rows"][0]
    assert row["usuario_consecutivo"] == "01"
    assert row["usuario_numDocumentoIdentificacion"] == "001"
    assert row["codigo"] == "0002"
    assert json.loads(row["nested"]) == {"a": 1}
    assert tables["usuarios"]["rows"][0]["extra"] is None
    for fmt in ("csv", "xlsx"):
        export = client.get(
            f"{BASE}/subsidiado/export", headers=AUTH,
            params={"tabla": "consultas", "formato": fmt, "columnas": "codigo:text"},
        )
        assert export.status_code == 200
        assert export.headers["Cache-Control"] == "no-store"
        if fmt == "csv":
            assert "0002" in export.text
    assert client.get(f"{BASE}/contributivo/datos", headers=AUTH).status_code == 404
    auth.permissions = frozenset()
    assert client.get(f"{BASE}/subsidiado/datos", headers=AUTH).status_code == 403


@pytest.mark.parametrize("services", [[], "bad", {"consultas": {}}, {"procedimientos": [1]}])
def test_invalid_services_leave_tables_intact(http: Any, services: Any) -> None:
    client, _ = http
    assert send(client, "subsidiado", document()).status_code == 200
    before = client.get(f"{BASE}/subsidiado/datos", headers=AUTH).json()
    rejected = send(client, "subsidiado", document("NEW", usuarios=[{"servicios": services}]))
    assert rejected.status_code == 422
    assert client.get(f"{BASE}/subsidiado/datos", headers=AUTH).json() == before


@pytest.mark.parametrize("services", [None, {}, {"consultas": None, "procedimientos": None}])
def test_optional_services_are_empty(http: Any, services: Any) -> None:
    client, _ = http
    response = send(client, "subsidiado", document(usuarios=[{"servicios": services}]))
    assert response.status_code == 200
    result = client.get(f"{BASE}/subsidiado/datos", headers=AUTH)
    assert result.status_code == 200
    assert result.json()["consultas"]["rows"] == []
    assert result.json()["procedimientos"]["rows"] == []


@pytest.mark.parametrize(
    ("where", "key"),
    [
        ("root", "regimen"),
        ("user", "regimen"),
        ("consultas", "regimen"),
        ("consultas", "numFactura"),
        ("procedimientos", "usuario_numDocumentoIdentificacion"),
    ],
)
def test_source_keys_cannot_override_regime_or_patient(http: Any, where: str, key: str) -> None:
    client, _ = http
    assert send(client, "subsidiado", document()).status_code == 200
    before = client.get(f"{BASE}/subsidiado/datos", headers=AUTH).content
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
    assert client.get(f"{BASE}/subsidiado/datos", headers=AUTH).content == before
