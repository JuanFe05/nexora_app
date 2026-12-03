"""Consulta y exportación independientes de Facturas Detalladas."""

from collections.abc import AsyncGenerator
from contextlib import aclosing
from datetime import date
from decimal import Decimal, localcontext
from typing import Annotated, Any, Literal, cast

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse, StreamingResponse

from nexora.identity_access.presentation.http.v1.dependencies.auth import (
    ContainerDep,
    require_permission,
)
from nexora.statistics.application.export import ExportColumn
from nexora.statistics.application.management_secretariat import (
    InvoiceFilter,
    ManagementSecretariatReport,
)
from nexora.statistics.application.ports import CatalogOption
from nexora.statistics.application.ser_laboral import SerLaboralExpired
from nexora.statistics.domain.filters import InvalidReportFilter
from nexora.statistics.domain.management_secretariat import COLUMNS, InvoiceRow
from nexora.statistics.infrastructure.export_writers import WRITERS
from nexora.statistics.infrastructure.management_secretariat_invoices import (
    management_secretariat_invoices,
)

PERMISSION = "statistics.administrative.management_secretariat.view"
_NO_STORE = {"Cache-Control": "no-store"}
_MAX_SER_LABORAL_BYTES = 25 * 1024 * 1024
_KEYS = frozenset(key for key, _, _ in COLUMNS)
_UNIFIED_COLUMNS = COLUMNS
_UNIFIED_KEYS = _KEYS


def _column_key(selector: str) -> str:
    key, separator, kind = selector.partition(":")
    return key if separator and key and kind and ":" not in kind else selector


router = APIRouter(
    prefix="/statistics/administrative/management-secretariat/detailed-invoices",
    tags=["estadistica"],
    dependencies=[Depends(require_permission(PERMISSION))],
)


async def get_report(request: Request, container: ContainerDep) -> ManagementSecretariatReport:
    # Application-owned, isolated from other reports; do not rebuild per HTTP page.
    state = request.app.state
    report = getattr(state, "management_secretariat_invoices_report", None)
    if report is None:
        report = management_secretariat_invoices(container.sqlserver)
        state.management_secretariat_invoices_report = report
    return report


def get_filters(
    fecha_inicial: Annotated[date, Query(description="Fecha inicial inclusiva")],
    fecha_final: Annotated[date, Query(description="Fecha final inclusiva")],
    sedes: Annotated[list[int] | None, Query()] = None,
    empresas: Annotated[list[int] | None, Query()] = None,
    lineas: Annotated[list[int] | None, Query()] = None,
    buscar: Annotated[
        str, Query(max_length=200, description="Texto literal en campos de salida")
    ] = "",
) -> InvoiceFilter:
    return InvoiceFilter(
        fecha_inicial,
        fecha_final,
        tuple(sedes or ()),
        tuple(empresas or ()),
        tuple(lineas or ()),
        buscar.strip(),
    )


ReportDep = Annotated[ManagementSecretariatReport, Depends(get_report)]
FiltersDep = Annotated[InvoiceFilter, Depends(get_filters)]


@router.post("/ser-laboral", summary="Cargar CSV Ser Laboral de Secretaría Gerencia")
async def upload_ser_laboral(request: Request) -> JSONResponse:
    content = bytearray()
    async for chunk in request.stream():
        if len(content) + len(chunk) > _MAX_SER_LABORAL_BYTES:
            raise HTTPException(
                status_code=413,
                detail="El archivo CSV supera el límite de 25 MiB.",
            )
        content.extend(chunk)
    ser_laboral = request.app.state.general_consumption_report.ser_laboral
    result = await ser_laboral.load(bytes(content))
    return JSONResponse(
        content=jsonable_encoder(result, custom_encoder={Decimal: str}),
        headers=_NO_STORE,
    )


@router.get("/filters/sites", summary="Sedes disponibles")
async def sites(report: ReportDep) -> list[CatalogOption]:
    return await report.sites()


@router.get("/filters/companies", summary="Empresas disponibles")
async def companies(report: ReportDep) -> list[CatalogOption]:
    return await report.companies()


@router.get("/filters/product-lines", summary="Líneas de producto disponibles")
async def product_lines(report: ReportDep) -> list[CatalogOption]:
    return await report.product_lines()


@router.get("", summary="Consultar Facturas Detalladas de Secretaría Gerencia")
async def page(
    response: Response,
    report: ReportDep,
    filters: FiltersDep,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[dict[str, str | None]]:
    result = await report.page(filters, limit, offset)
    response.headers.update({**_NO_STORE, "X-Total-Count": str(result.total)})
    return result.items


@router.get(
    "/export/unified",
    summary="Exportar Facturas Detalladas y Ser Laboral en un archivo",
    response_class=StreamingResponse,
)
async def export_unified(
    request: Request,
    report: ReportDep,
    filters: FiltersDep,
    formato: Annotated[Literal["csv", "xlsx"], Query()],
    ser_laboral_id: Annotated[str, Query(min_length=1)],
    columnas: Annotated[
        list[str] | None,
        Query(max_length=len(_UNIFIED_COLUMNS), description="Claves API repetibles"),
    ] = None,
) -> StreamingResponse:
    try:
        ser_rows = request.app.state.general_consumption_report.ser_laboral.rows(ser_laboral_id)
    except SerLaboralExpired as exc:
        raise HTTPException(
            status_code=410,
            detail="El archivo de Ser Laboral expiró; cárgalo de nuevo.",
        ) from exc

    selected_keys = [_column_key(selector) for selector in columnas] if columnas else []
    keys = set(selected_keys) if columnas is not None else _UNIFIED_KEYS
    if columnas is not None:
        unknown = sorted(keys - _UNIFIED_KEYS)
        if unknown:
            raise InvalidReportFilter(f"Columnas desconocidas: {', '.join(unknown)}.")
        if len(keys) != len(selected_keys):
            raise InvalidReportFilter("No se permiten columnas duplicadas.")
    selected = [
        (key, label, kind)
        for key, label, kind in _UNIFIED_COLUMNS
        if key in keys
    ]
    columns = [
        ExportColumn(
            label,
            "date" if kind == "date" else "number" if kind == "number" and formato == "csv"
            else "text",
        )
        for _, label, kind in selected
    ]
    writer, media_type, extension = WRITERS[formato]
    chunks = report.export_chunks(filters)
    try:
        first = await anext(chunks, [])
    except BaseException:
        await chunks.aclose()
        raise

    def project(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
        return [
            {
                label: row.get(key, row.get("cnsctvo_dcto") if key == "nmro_dcto" else None)
                for key, label, _ in selected
            }
            for row in rows
        ]

    async def output_rows() -> AsyncGenerator[list[dict[str, Any]]]:
        if first:
            yield project(first)
        async for chunk in chunks:
            yield project(chunk)
        for offset in range(0, len(ser_rows), 2000):
            yield project(ser_rows[offset : offset + 2000])

    async def body() -> AsyncGenerator[bytes]:
        async with aclosing(chunks), aclosing(output_rows()) as rows:
            output = cast(AsyncGenerator[bytes], writer(columns, rows))
            async with aclosing(output):
                while True:
                    with localcontext(prec=38):
                        block = await anext(output, None)
                    if block is None:
                        break
                    yield block

    filename = (
        "secretaria-gerencia-unificado_"
        f"{filters.fecha_inicial}_{filters.fecha_final}.{extension}"
    )
    return StreamingResponse(
        body(),
        media_type=media_type,
        headers={**_NO_STORE, "Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get(
    "/export",
    summary="Exportar solo Facturas Detalladas (CSV o Excel)",
    description="Mismos filtros de consulta, sin paginación. Las columnas siguen su orden oficial.",
    response_class=StreamingResponse,
)
async def export(
    report: ReportDep,
    filters: FiltersDep,
    formato: Annotated[Literal["csv", "xlsx"], Query()],
    columnas: Annotated[
        list[str] | None, Query(max_length=len(COLUMNS), description="Claves API repetibles")
    ] = None,
) -> StreamingResponse:
    selected_keys = [_column_key(selector) for selector in columnas] if columnas else []
    keys = set(selected_keys) if columnas is not None else _KEYS
    if columnas is not None:
        unknown = sorted(keys - _KEYS)
        if unknown:
            raise InvalidReportFilter(f"Columnas desconocidas: {', '.join(unknown)}.")
        if len(keys) != len(selected_keys):
            raise InvalidReportFilter("No se permiten columnas duplicadas.")
    selected = [(key, label, kind) for key, label, kind in COLUMNS if key in keys]
    columns = [
        ExportColumn(
            label,
            "date" if kind == "date" else "number" if kind == "number" and formato == "csv"
            else "text",
        )
        for _, label, kind in selected
    ]
    writer, media_type, extension = WRITERS[formato]
    chunks = report.export_chunks(filters)
    try:
        first = await anext(chunks, [])  # Abrir la consulta antes de enviar cabeceras.
    except BaseException:
        await chunks.aclose()
        raise

    def project(chunk: list[InvoiceRow]) -> list[dict[str, Any]]:
        return [{label: row[key] for key, label, _ in selected} for row in chunk]

    async def rows() -> AsyncGenerator[list[dict[str, Any]]]:
        if first:
            yield project(first)
        async for chunk in chunks:
            yield project(chunk)

    async def body() -> AsyncGenerator[bytes]:
        async with aclosing(chunks), aclosing(rows()) as output_rows:
            output = cast(AsyncGenerator[bytes], writer(columns, output_rows))
            async with aclosing(output):
                while True:
                    # Decimal.normalize() en el escritor CSV debe conservar los 38 dígitos.
                    with localcontext(prec=38):
                        block = await anext(output, None)
                    if block is None:
                        break
                    yield block

    filename = (
        "secretaria-gerencia-facturas-detalladas_"
        f"{filters.fecha_inicial}_{filters.fecha_final}.{extension}"
    )
    return StreamingResponse(
        body(),
        media_type=media_type,
        headers={**_NO_STORE, "Content-Disposition": f'attachment; filename="{filename}"'},
    )
