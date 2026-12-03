"""Public HTTP contract with a synthetic SQL Server reader."""

import asyncio
import csv
from collections.abc import Iterator
from decimal import Decimal
from io import BytesIO, StringIO
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from openpyxl import load_workbook
from tests.unit.statistics.test_detailed_invoices import END, START, FakeReader
from tests.unit.statistics.test_general_consumption import Fees, Source, invoice
from tests.unit.statistics.test_router import DATES, FakeAuthentication

from nexora.bootstrap.app import _register_error_handlers, create_app
from nexora.identity_access.presentation.http.v1.dependencies.auth import get_authenticate_use_case
from nexora.statistics.application.general_consumption import GeneralConsumptionReport
from nexora.statistics.application.management_secretariat import (
    InvoiceFilter,
    ManagementSecretariatReport,
)
from nexora.statistics.application.ser_laboral import SerLaboralExpired
from nexora.statistics.domain.filters import ReportFilter
from nexora.statistics.infrastructure.queries.detailed_invoices import (
    CONSUMPTION_INVOICES_EXPORT_QUERY,
)
from nexora.statistics.presentation.http.v1 import router as statistics_routes

BASE = "/statistics/administrative/management-secretariat/detailed-invoices"
PERMISSION = "statistics.administrative.management_secretariat.view"
OLD_PERMISSION = "statistics.reports.detailed_invoices.view"
HEADERS = """Sede
Empresa
No. Transacción / No. Documento / No. Admisión
Factura
Fecha Factura
Tipo Atención / Servicio
No. Admisión
Código (Interno / CUPS)
Descripción Servicio / Procedimiento
Tipo Id. Paciente
Número Id. Paciente
Nombre Paciente
F. Ingreso Paciente
F. Egreso Paciente
Nombre Médico Ordena
Nombre Médico Realiza
Cod. Dx
Descripción DX (CIE10)
Valor Servicios
Valor Suministros
Cantidad
Valor Unitario
Cantidad * Vlr. Unitario
Vlr. Total Servicios / Suministros
Vlr. Copago & Cuota Moderadora
Pago Particular
Descuento
Asesor / Facturador
Autorización
Nombre Mes""".splitlines()
AMOUNT = "-12345678901234567890123456789.123456789"
UNIFIED_HEADERS = HEADERS


class FakeSerLaboralCache:
    content: bytes | None = None

    async def load(self, content: bytes) -> dict[str, Any]:
        self.content = content
        return {
            "ser_laboral_id": "ser-token",
            "total": 1,
            "filas": [],
            "omitidas": 0,
            "advertencias": [],
        }

    def rows(self, token: str) -> list[dict[str, Any]]:
        if token != "ser-token":
            raise SerLaboralExpired()
        return [{"sede": "Sede CSV", "cnsctvo_dcto": "SL-01", "rslcn": "CUMS-01"}]


@pytest.fixture
def http() -> Iterator[tuple[TestClient, FakeReader, FakeAuthentication]]:
    service = invoice(
        sede="  Sede\t Norte ", cc_afldo=" 001234 ", cdgo_prcdmnto="00 AB",
        factura="NO USAR", nmro_dcto="FE-0001", mes_dcto="NO USAR",
        lna_prdcto=" Consulta ", cdgo_tpo_dcmnto="CC",
        procedimiento="Servicio", cdgo_dgnstco=" 0A1 ", dscrpcn_dgnstco=" Diagnóstico ",
        prfsnl_salud_ordn=" Ordena ", prfsnl_salud_rlza=" Realiza ", nmro_atrzcn_eps="0009",
        fcha_ingrso_pcnte="2026-01-07T12:00:00", fcha_egreso="2026-01-08",
        cntdd=Decimal("1.25"), vlr_untro=Decimal(AMOUNT),
        vlr_srvcs=Decimal(AMOUNT), cntdd1=Decimal(AMOUNT),
    )
    supply = service | {
        "cdgo_prcdmnto": "0009", "rslcn": "CUMS", "procedimiento": "Insumo 100%",
        "cntdd": 2, "vlr_untro": Decimal("0.125"), "vlr_srvcs": 0,
        "vlr_smnstrs": Decimal("0.25"), "cntdd1": Decimal("0.25"),
    }
    private = invoice(
        cnsctvo_dcto="0002", emprs="PARTICULAR", admision="0007", pnto_atncn="URGENCIAS",
        procedimiento="Particular", vlr_frmas_pgo_tpo1="20.50", vlr_frmas_pgo_tpo2="3.75",
    )
    reader = FakeReader([
        service, service | {"cdgo_prcdmnto": "2"}, supply,
        supply, private, private | {"dscrp_transcn": "FACTURA AGRUPADA"},
    ])
    authentication = FakeAuthentication()
    authentication.permissions = frozenset({PERMISSION})
    app = FastAPI()
    _register_error_handlers(app)
    app.state.container = SimpleNamespace(sqlserver=reader)
    app.state.general_consumption_report = SimpleNamespace(ser_laboral=FakeSerLaboralCache())
    # Mount the exported router when available; on base the new URLs must return 404.
    if hasattr(statistics_routes, "management_secretariat_router"):
        app.include_router(statistics_routes.management_secretariat_router)
    app.include_router(statistics_routes.statistics_router)
    app.dependency_overrides[get_authenticate_use_case] = lambda: authentication
    with TestClient(app, headers={"Authorization": "Bearer test-token"}) as client:
        yield client, reader, authentication


def get(client: TestClient, suffix: str = "", **params: Any) -> Any:
    return client.get(BASE + suffix, params=DATES | params)


def test_application_mounts_secretariat_api_with_its_own_permission(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    reader = FakeReader([])
    authentication = FakeAuthentication()
    authentication.permissions = frozenset({OLD_PERMISSION})
    container = SimpleNamespace(sqlserver=reader, database=SimpleNamespace(session=None))
    monkeypatch.setattr("nexora.bootstrap.app.build_container", lambda settings: container)
    settings = SimpleNamespace(
        app_name="Test", is_production=False, api_prefix="/api/v1", allowed_origins=(),
    )
    app = create_app(settings)  # type: ignore[arg-type]
    app.dependency_overrides[get_authenticate_use_case] = lambda: authentication
    client = TestClient(app)
    headers = {"Authorization": "Bearer test-token"}
    url = "/api/v1" + BASE

    denied = client.get(url, params=DATES, headers=headers)
    assert denied.status_code == 403
    assert reader.calls == []

    authentication.permissions = frozenset({PERMISSION})
    allowed = client.get(url, params=DATES, headers=headers)
    assert allowed.status_code == 200
    assert allowed.json() == []
    assert reader.calls
    assert client.get("/health").json() == {"status": "ok"}
    client.close()


def test_page_maps_exact_columns_and_preserves_grouping_across_chunks(http: Any) -> None:
    client, reader, _ = http
    response = get(client, buscar="  001234 ", sedes=[3, 3], empresas=[9], lineas=[5], limit=2)
    assert response.status_code == 200 and response.headers["X-Total-Count"] == "3"
    assert response.headers["Cache-Control"] == "no-store"
    service, supply = response.json()
    assert list(service.values()) == [
        "SEDE NORTE", "EPS X", "0001", None, "2026-01-31", "CONSULTA", "0", "00 AB",
        "SERVICIO", "CC", "001234", "ANA PÉREZ", "2026-01-07", "2026-01-08",
        "ORDENA", "REALIZA", "0A1", "DIAGNÓSTICO",
        AMOUNT, "0", "1.25", AMOUNT, AMOUNT, "-12345678901234567890123456788.623456789",
        "15.25", "0", "0", "ASESOR REALIZA", "0009", "ENERO",
    ]
    assert supply["cdgo_prcdmnto"] == "0009" and "rslcn" not in supply
    assert list(supply.values())[18:27] == ["0", "0.25", "2", "0.125", "0.25", "0", "0", "0", "0"]
    assert reader.calls == [(CONSUMPTION_INVOICES_EXPORT_QUERY, {
        "fecha_inicial": START, "fecha_final": END, "filtrar_sedes": 1,
        "filtrar_empresas": 1, "filtrar_lineas": 1, "sedes": [3], "empresas": [9],
        "lineas": [5],
    })]
    offset = get(client, buscar="001234", limit=1, offset=2)
    assert offset.status_code == 200 and offset.headers["X-Total-Count"] == "3"
    assert offset.json() == [supply]
    search = get(client, buscar="iNsUmO 100%")
    assert search.status_code == 200 and search.headers["X-Total-Count"] == "2"
    assert search.json() == [supply, supply]
    no_page = get(client, buscar="INSUMO", offset=9)
    assert no_page.status_code == 200 and no_page.headers["X-Total-Count"] == "2"
    assert no_page.json() == []


async def test_economic_fields_and_order_match_general_consumption(http: Any) -> None:
    client, reader, _ = http
    report = GeneralConsumptionReport(Source(reader.rows), Source([]), fees=Fees())
    try:
        reference = (await report.build(ReportFilter(START, END, (), (), ())))["facturas"]
    finally:
        await report.aclose()
    result = get(client)
    assert result.status_code == 200 and result.headers["X-Total-Count"] == "4"
    actual = result.json()
    assert [row["nmro_dcto"] for row in actual] == [row["cnsctvo_dcto"] for row in reference]
    assert [row["procedimiento"] for row in actual] == [row["procedimiento"] for row in reference]
    keys = (
        "vlr_srvcs", "vlr_smnstrs", "cntdd", "vlr_untro", "cntdd1",
        "total_cntdd1", "vlr_copago", "pago_tpo1", "pago_tpo2",
    )
    assert [[Decimal(row[key]) for key in keys] for row in actual] == [
        [row[key] for key in keys] for row in reference
    ]
    assert [actual[-1][key] for key in ("vlr_copago", "pago_tpo1", "pago_tpo2")] == [
        "0", "20.5", "3.75",
    ]


@pytest.mark.parametrize("formato", ["csv", "xlsx"])
def test_export_headers_and_precision_with_same_filters_without_pagination(
    http: Any, formato: str
) -> None:
    client, reader, _ = http
    selected = {"buscar": "001234", "sedes": [3], "empresas": [9], "lineas": [5]}
    page = get(client, **selected)
    assert page.status_code == 200
    response = get(client, "/export", formato=formato, **selected)
    assert response.status_code == 200 and response.headers["Cache-Control"] == "no-store"
    assert response.headers["Content-Disposition"] == (
        'attachment; filename="secretaria-gerencia-facturas-detalladas_'
        f'2026-01-01_2026-01-31.{formato}"'
    )
    if formato == "csv":
        rows = list(csv.reader(StringIO(response.content.decode("utf-8-sig")), delimiter=";"))
    else:
        workbook = load_workbook(BytesIO(response.content), read_only=True)
        try:
            rows = [list(row) for row in workbook.active.values]
        finally:
            workbook.close()
    assert rows[0] == HEADERS
    page_rows = []
    for row in page.json():
        values = [value or "" for value in row.values()]
        for index in (4, 12, 13):
            if values[index]:
                year, month, day = values[index].split("-")
                values[index] = f"{day}/{month}/{year}"
        page_rows.append(values)
    assert [[cell or "" for cell in row] for row in rows[1:]] == page_rows
    assert rows[1][4] == "31/01/2026" and rows[1][10] == "001234"
    assert rows[1][20:22] == ["1.25", AMOUNT]
    assert len(reader.calls) == 1
    assert reader.calls[0][0] == CONSUMPTION_INVOICES_EXPORT_QUERY


def test_ser_laboral_upload_uses_secretariat_permission_and_returns_cached_token(http: Any) -> None:
    client, reader, _ = http
    response = client.post(
        BASE + "/ser-laboral",
        content=b"synthetic csv",
        headers={"Content-Type": "text/csv"},
    )
    assert response.status_code == 200
    assert response.json()["ser_laboral_id"] == "ser-token"
    assert response.headers["Cache-Control"] == "no-store"
    assert client.app.state.general_consumption_report.ser_laboral.content == b"synthetic csv"
    assert reader.calls == []


@pytest.mark.parametrize(
    "permission",
    [OLD_PERMISSION, "statistics.administrative.general_consumption.view"],
)
def test_ser_laboral_upload_rejects_non_secretariat_permissions(
    http: Any, permission: str
) -> None:
    client, reader, authentication = http
    authentication.permissions = frozenset({permission})
    response = client.post(BASE + "/ser-laboral", content=b"synthetic csv")
    assert response.status_code == 403
    assert response.json() == {"detail": "No tiene permisos para ejecutar esta operacion"}
    assert reader.calls == []


def test_unified_export_rejects_general_consumption_only_permission(http: Any) -> None:
    client, reader, authentication = http
    authentication.permissions = frozenset({"statistics.administrative.general_consumption.view"})
    response = get(client, "/export/unified", formato="csv", ser_laboral_id="ser-token")
    assert response.status_code == 403
    assert response.json() == {"detail": "No tiene permisos para ejecutar esta operacion"}
    assert reader.calls == []


@pytest.mark.parametrize("formato", ["csv", "xlsx"])
def test_unified_export_contains_invoice_and_ser_laboral_rows_only(http: Any, formato: str) -> None:
    client, reader, _ = http
    page = get(client, buscar="001234")
    response = get(
        client,
        "/export/unified",
        buscar="001234",
        formato=formato,
        ser_laboral_id="ser-token",
    )
    assert page.status_code == response.status_code == 200
    assert response.headers["Cache-Control"] == "no-store"
    assert response.headers["Content-Disposition"] == (
        'attachment; filename="secretaria-gerencia-unificado_2026-01-01_2026-01-31.'
        f'{formato}"'
    )
    if formato == "csv":
        rows = list(csv.reader(StringIO(response.content.decode("utf-8-sig")), delimiter=";"))
    else:
        workbook = load_workbook(BytesIO(response.content), read_only=True)
        try:
            rows = [list(row) for row in workbook.active.values]
        finally:
            workbook.close()
    assert rows[0] == UNIFIED_HEADERS
    assert len(rows[0]) == 30
    assert len(rows) == 1 + len(page.json()) + 1
    assert rows[-1][0] == "Sede CSV" and rows[-1][2] == "SL-01"
    assert len(rows[-1]) <= 3 or rows[-1][3] in ("", None)
    assert "CUMS-01" not in rows[-1]
    assert len(reader.calls) == 1


def test_unified_export_rejects_removed_ser_laboral_columns(http: Any) -> None:
    client, reader, _ = http
    response = get(
        client,
        "/export/unified",
        formato="csv",
        ser_laboral_id="ser-token",
        columnas="rslcn",
    )
    assert response.status_code == 422
    assert response.json() == {"detail": "Columnas desconocidas: rslcn."}
    assert reader.calls == []


def test_unified_export_rejects_missing_or_expired_ser_laboral_before_sql(http: Any) -> None:
    client, reader, _ = http
    missing = get(client, "/export/unified", formato="csv")
    expired = get(client, "/export/unified", formato="csv", ser_laboral_id="expired")
    assert missing.status_code == 422
    assert expired.status_code == 410
    assert reader.calls == []


@pytest.mark.parametrize("columns", [["cc_afldo", "sede"], ["cc_afldo:text", "sede:text"]])
def test_selected_columns_keep_canonical_order_even_without_rows(
    http: Any, columns: list[str]
) -> None:
    client, reader, _ = http
    reader.rows = []
    result = get(client, "/export", formato="csv", columnas=columns)
    assert result.status_code == 200
    assert result.content == "\ufeffSede;Número Id. Paciente\r\n".encode()


@pytest.mark.parametrize(("columns", "detail"), [
    (["other"], "Columnas desconocidas: other."),
    (["sede", "sede"], "No se permiten columnas duplicadas."),
])
def test_invalid_columns_never_open_sql(http: Any, columns: list[str], detail: str) -> None:
    client, reader, _ = http
    result = get(client, "/export", formato="csv", columnas=columns)
    assert result.status_code == 422 and result.json() == {"detail": detail}
    assert reader.calls == []


@pytest.mark.parametrize(
    "suffix",
    [
        "",
        "/export",
        "/export/unified",
        "/filters/sites",
        "/filters/companies",
        "/filters/product-lines",
    ],
)
def test_detailed_invoices_permission_does_not_grant_secretariat_access(
    http: Any, suffix: str
) -> None:
    client, reader, authentication = http
    authentication.permissions = frozenset({OLD_PERMISSION})
    result = get(client, suffix, formato="csv")
    assert result.status_code == 403
    assert result.json() == {"detail": "No tiene permisos para ejecutar esta operacion"}
    assert reader.calls == []


async def test_snapshot_single_flight_chunk_boundaries_and_independent_rows() -> None:
    source = Source([invoice(cnsctvo_dcto=f"{index:04d}") for index in range(1001)])
    report = ManagementSecretariatReport(source)
    filters = InvoiceFilter(START, END, (), ())
    first, boundary = await asyncio.gather(
        report.page(filters, 1, 0), report.page(filters, 3, 499),
    )
    assert first.total == boundary.total == 1001
    assert [row["nmro_dcto"] for row in boundary.items] == ["0499", "0500", "0501"]
    chunks = [chunk async for chunk in report.export_chunks(filters)]
    assert [len(chunk) for chunk in chunks] == [500, 500, 1]
    assert chunks[0][0] == first.items[0]
    assert chunks[-1][0]["nmro_dcto"] == "1000"
    first.items[0]["sede"] = "mutated by caller"
    assert (await report.page(filters, 1, 0)).items[0] == chunks[0][0]
    empty = await report.page(filters, 100, 2000)
    assert empty.items == [] and empty.total == 1001
    assert source.calls == [filters]


async def test_snapshot_expiry_rebuilds_with_current_source(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        "nexora.statistics.application.management_secretariat._SNAPSHOT_TTL", 0.01,
    )
    source = Source([invoice(cnsctvo_dcto="0001")])
    report = ManagementSecretariatReport(source)
    filters = InvoiceFilter(START, END, (), ())
    first = await report.page(filters, 1, 0)
    assert first.total == 1 and first.items[0]["nmro_dcto"] == "0001"
    await asyncio.sleep(0.03)
    source.rows = [invoice(cnsctvo_dcto="0002")]
    second = await report.page(filters, 1, 0)
    assert second.total == 1 and second.items[0]["nmro_dcto"] == "0002"
    assert source.calls == [filters, filters]


async def test_distinct_search_filters_and_bounded_snapshot_eviction() -> None:
    source = Source([invoice(procedimiento="Consulta 100%")])
    report = ManagementSecretariatReport(source)
    filters = [InvoiceFilter(START, END, (), (), buscar=search)
               for search in ("", "100%", "absent")]
    results = [await report.page(current, 1, 0) for current in filters]
    assert [result.total for result in results] == [1, 1, 0]
    assert results[0].items == results[1].items and results[2].items == []
    assert (await report.page(filters[0], 1, 0)) == results[0]
    assert source.calls == [*filters, filters[0]]


async def test_failed_build_is_not_cached_and_closes_source() -> None:
    class FailingSource(Source):
        closed = 0
        fail = True

        async def stream(self, filters: ReportFilter) -> Any:
            try:
                async for chunk in super().stream(filters):
                    yield chunk
                    if self.fail:
                        raise RuntimeError("synthetic reader failure")
            finally:
                self.closed += 1

    source = FailingSource([invoice()])
    report = ManagementSecretariatReport(source)
    filters = InvoiceFilter(START, END, (), ())
    with pytest.raises(RuntimeError, match="^synthetic reader failure$"):
        await report.page(filters, 1, 0)
    assert source.closed == 1 and source.calls == [filters]
    source.fail = False
    result = await report.page(filters, 1, 0)
    assert result.total == 1 and len(result.items) == 1
    assert source.closed == 2 and source.calls == [filters, filters]


def test_existing_detailed_invoice_response_is_unchanged(http: Any) -> None:
    client, reader, authentication = http
    authentication.permissions = frozenset({OLD_PERMISSION})
    reader.rows = [{"nmro_dcto": "F-01", "vlr_factrdo": 9, "total_registros": 1}]
    result = client.get("/statistics/reports/detailed-invoices", params=DATES)
    assert result.status_code == 200 and result.headers["X-Total-Count"] == "1"
    assert result.content == b'[{"nmro_dcto":"F-01","vlr_factrdo":9}]'
    query, params = reader.calls[0]
    assert query.name == "statistics.detailed_invoices" and "buscar" not in params
    assert "CAST(d.vlr_untro AS BIGINT)" in query.sql
