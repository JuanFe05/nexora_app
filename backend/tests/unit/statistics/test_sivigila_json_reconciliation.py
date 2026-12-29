"""Contract tests for stateless reconciliation against unrestricted invoices."""

import copy
from datetime import date
from typing import Any

import pytest
from tests.unit.statistics.test_sivigila_json_stateless import AUTH, BASE, document, http

from nexora.statistics.application.report import Report
from nexora.statistics.application.sivigila_json_reconciliation import Reconciliation, reconcile
from nexora.statistics.domain.filters import ReportFilter
from nexora.statistics.presentation.http.v1.sivigila_json_router import get_reconciliation_report

assert http  # shared authenticated stateless-router fixture

SITE = "FLORIDA-CRA 19 # 10-32"


def files() -> list[dict[str, Any]]:
    return [{"regimen": regime, "nombre": regime + ".json", "documento": document()}
            for regime in ("subsidiado", "contributivo")]


def invoice(**changes: Any) -> dict[str, Any]:
    return {"cdgo_prcdmnto": "890201", "cc_afldo": "0012",
            "fcha_dcto": date(2025, 3, 5), "sede": SITE} | changes


@pytest.mark.parametrize("changes", [
    {"cdgo_prcdmnto": "other"}, {"cc_afldo": "other"},
    {"fcha_dcto": date(2025, 3, 6)}, {"fcha_dcto": date(2025, 4, 5)},
])
def test_all_four_parts_required(changes: dict[str, Any]) -> None:
    result = reconcile(files(), [invoice(**changes)])
    assert result["resumen"] == {"total_importados": 4, "encontrados": 0,
                                 "actualizados": 0, "sin_coincidencia": 4,
                                 "ambiguos": 0, "sedes_no_configuradas": 0}
    assert all(r["estado"] == "sin_coincidencia" and r["cod_prestador_nuevo"] is None
               for r in result["detalle"])


@pytest.mark.parametrize(("sites", "state", "code"), [
    ([SITE, " florida-cra  19 # 10-32 "], "actualizado", "762750239501"),
    ([SITE, "MIRANDA-CL 10 # 7-31"], "ambiguo", None),
    (["UNMAPPED"], "sede_no_configurada", None),
    (["SEDE 3 CRA 19 # 10-52"], "actualizado", "762750239506"),
    (["MIRANDA-CL 10 # 7-31"], "actualizado", "194550801701"),
    (["CORINTO-CL 7 # 7 -79"], "actualizado", "192120801702"),
])
def test_states_and_immutable_identification(sites: list[str], state: str, code: str) -> None:
    originals = files()
    originals[0]["documento"]["usuarios"][0]["servicios"]["consultas"][0].update(
        {"CUPS_ID_DIA_MES": "original", "codPrestador": "old", "other": "untouched"})
    before = copy.deepcopy(originals)
    rows = [invoice(sede=s, cdgo_prcdmnto=" 890201 ", cc_afldo=" 0012 ") for s in sites]
    result = reconcile(originals, rows)
    assert originals == before
    assert reconcile(originals, rows) == result
    detail = result["detalle"]
    assert [r["regimen"] for r in detail] == ["subsidiado"] * 2 + ["contributivo"] * 2
    assert [r["archivo"] for r in detail] == ["subsidiado.json"] * 2 + ["contributivo.json"] * 2
    for r in (detail[0], detail[2]):
        assert r["estado"] == state
        assert r["cod_prestador_nuevo"] == code
        assert (r["usuario_indice"], r["servicio_indice"], r["fila"], r["tipo"]) == (
            0, 0, 0, "consultas")
        assert (r["cups"], r["documento"], r["dia"], r["mes"]) == (
            "890201", "0012", "05", "MARZO")
        assert r["cups_id_dia_mes"] == "890201001205MARZO"
        if state == "ambiguo":
            assert r["sede"] is None
    assert detail[0]["cod_prestador_anterior"] == "old"
    assert detail[1]["mes"] == "ENERO"
    assert result["resumen"]["encontrados"] == 2
    assert result["resumen"]["actualizados"] == (2 if code else 0)
    assert result["resumen"]["ambiguos"] == (2 if state == "ambiguo" else 0)
    assert result["resumen"]["sedes_no_configuradas"] == (
        2 if state == "sede_no_configurada" else 0)


async def test_single_stream_pass() -> None:
    class Source:
        calls = 0

        async def stream(self, filters: ReportFilter) -> Any:
            self.calls += 1
            assert filters.sedes == (1,)
            yield [invoice()]
            yield [invoice()]

    source = Source()
    result = await Reconciliation(Report(source)).build(  # type: ignore[arg-type]
        files(), ReportFilter(date(2025, 3, 1), date(2025, 3, 31), (1, 1), ()))
    assert source.calls == 1
    assert result["resumen"]["actualizados"] == 2


def test_route_contract_and_filters(http: Any) -> None:
    client, auth = http
    class FakeReport:
        calls = 0

        async def sites(self) -> Any:
            return [{"id": 1, "nombre": SITE}]

        companies = sites
        product_lines = sites

        async def export_chunks(self, filters: ReportFilter) -> Any:
            self.calls += 1
            assert filters.sedes == (1, 2)
            assert filters.empresas == (3,)
            assert filters.lineas == (4,)
            yield [invoice()]

    report = FakeReport()
    client.app.dependency_overrides[get_reconciliation_report] = lambda: report
    params = [("fecha_inicial", "2025-03-01"), ("fecha_final", "2025-03-31"),
              ("sedes", "1"), ("sedes", "1"), ("sedes", "2"),
              ("empresas", "3"), ("empresas", "3"), ("lineas", "4"), ("lineas", "4")]
    url = f"{BASE}/conciliar"
    body = {"archivos": files()}
    response = client.post(url, params=params, json=body, headers=AUTH)
    assert response.status_code == 200
    assert response.headers["Cache-Control"] == "no-store"
    assert response.json() == reconcile(files(), [invoice()])
    assert report.calls == 1
    for catalog in ("sites", "companies", "product-lines"):
        response = client.get(f"{BASE}/filters/{catalog}", headers=AUTH)
        assert response.status_code == 200
        assert response.json() == [{"id": 1, "nombre": SITE}]
    assert client.post(url, json=body, headers=AUTH).status_code == 422
    assert client.post(url, params={"fecha_inicial": "2025-04-01",
                                  "fecha_final": "2025-03-01"},
                       json=body, headers=AUTH).json() == {
        "detail": "La fecha inicial no puede ser posterior a la final."}
    for invalid in ([], files() * 2, [files()[0], files()[0]],
                    [files()[0] | {"regimen": "bad"}]):
        assert client.post(url, params=params, json={"archivos": invalid},
                           headers=AUTH).status_code == 422
    assert report.calls == 1
    assert client.post(url, params=params, json=body).status_code == 401
    auth.permissions = frozenset({"statistics.administrative.sivigila.view"})
    assert client.post(url, params=params, json=body, headers=AUTH).status_code == 403
    assert client.get(f"{BASE}/filters/sites", headers=AUTH).status_code == 403


def test_route_body_limit(http: Any, monkeypatch: pytest.MonkeyPatch) -> None:
    from nexora.statistics.presentation.http.v1 import sivigila_json_router

    client, _ = http
    client.app.dependency_overrides[get_reconciliation_report] = lambda: None
    monkeypatch.setattr(sivigila_json_router, "MAX_RECONCILIATION_BYTES", 10, raising=False)
    response = client.post(f"{BASE}/conciliar",
                           params={"fecha_inicial": "2025-03-01", "fecha_final": "2025-03-31"},
                           json={"archivos": files()}, headers=AUTH)
    assert response.status_code == 413
    assert response.json() == {"detail": "El cuerpo excede el límite de 60 MB."}


def test_row_positions_match_processing_order() -> None:
    from tests.unit.statistics.test_sivigila_json_stateless import raw

    from nexora.statistics.application.sivigila_json import process_document

    original = document()
    original["usuarios"].append(copy.deepcopy(original["usuarios"][0]))
    original["usuarios"][0]["servicios"]["consultas"].append(
        copy.deepcopy(original["usuarios"][0]["servicios"]["consultas"][0]))
    file = {"regimen": "subsidiado", "nombre": "a.json", "documento": original}
    processed = process_document(raw(original), "subsidiado", "a.json")
    result = reconcile([file], [invoice()])
    assert [(r["tipo"], r["usuario_indice"], r["servicio_indice"], r["fila"])
            for r in result["detalle"]] == [
        ("consultas", 0, 0, 0), ("consultas", 0, 1, 1), ("procedimientos", 0, 0, 0),
        ("consultas", 1, 0, 2), ("procedimientos", 1, 0, 1)]
    for row in result["detalle"]:
        expected = processed["tablas"][row["tipo"]]["rows"][row["fila"]]
        assert row["cups_id_dia_mes"] == expected["CUPS_ID_DIA_MES"]
    assert result["resumen"] == {"total_importados": 5, "encontrados": 3,
                                 "actualizados": 3, "sin_coincidencia": 2,
                                 "ambiguos": 0, "sedes_no_configuradas": 0}


@pytest.mark.parametrize(("invoice_code", "matches"), [
    ("89020101", True), (" 89020101 ", True), ("890201", True),
    ("8902011", False), ("890201012", False), ("89020201", False),
])
def test_invoice_code_of_eight_digits_uses_first_six(invoice_code: str, matches: bool) -> None:
    result = reconcile(files(), [invoice(cdgo_prcdmnto=invoice_code)])
    assert (result["detalle"][0]["estado"] == "actualizado") is matches
