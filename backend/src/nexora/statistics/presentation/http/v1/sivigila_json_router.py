"""API sin estado de Validación JSON: procesa, concilia y exporta sin conservar nada."""

import asyncio
import json
from collections.abc import AsyncIterator
from datetime import date
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from nexora.identity_access.presentation.http.v1.dependencies.auth import require_permission
from nexora.shared_kernel.export import ExportColumn
from nexora.shared_kernel.export_writers import WRITERS, xlsx_book_stream
from nexora.statistics.application import sivigila_json
from nexora.statistics.application.ports import CatalogOption
from nexora.statistics.application.report import Report
from nexora.statistics.application.sivigila_json_reconciliation import Reconciliation
from nexora.statistics.domain.filters import InvalidReportFilter, ReportFilter


def get_reconciliation_report(request: Request) -> Report:
    return request.app.state.sivigila_json_report  # type: ignore[no-any-return]

PERMISSION = "statistics.administrative.sivigila_json.view"
TABLES = ("transaccion", "usuarios", "consultas", "procedimientos")
MAX_EXPORT_ROWS = 200_000
MAX_RECONCILIATION_BYTES = 60 * 1024 * 1024


class ReconciliationFile(BaseModel):
    model_config = ConfigDict(extra="forbid")
    regimen: Literal["subsidiado", "contributivo"]
    nombre: str = Field(min_length=1, max_length=255)
    documento: dict[str, Any]


class ReconciliationBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    archivos: list[ReconciliationFile] = Field(min_length=1, max_length=2)


class ExportColumnIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(min_length=1, max_length=120)
    type: Literal["text"]


class ExportBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    tabla: Literal["transaccion", "usuarios", "consultas", "procedimientos"]
    formato: Literal["csv", "xlsx"]
    columnas: list[ExportColumnIn] = Field(min_length=1, max_length=400)
    filas: list[dict[str, str | int | float | bool | None]] = Field(max_length=MAX_EXPORT_ROWS)


router = APIRouter(prefix="/statistics/administrative/sivigila-json", tags=["estadistica"])
Principal = Depends(require_permission(PERMISSION))
ReportDep = Annotated[Report, Depends(get_reconciliation_report)]


@router.get("/filters/sites", summary="Sedes disponibles")
async def sites(principal: Annotated[Any, Principal], report: ReportDep) -> list[CatalogOption]:
    return await report.sites()


@router.get("/filters/companies", summary="Empresas disponibles")
async def companies(principal: Annotated[Any, Principal], report: ReportDep) -> list[CatalogOption]:
    return await report.companies()


@router.get("/filters/product-lines", summary="Líneas de producto disponibles")
async def product_lines(
    principal: Annotated[Any, Principal], report: ReportDep,
) -> list[CatalogOption]:
    return await report.product_lines()


@router.post("/conciliar", summary="Conciliar los servicios JSON con Facturas Detalladas",
             description="Recibe archivos (regimen, nombre, documento), uno por régimen, "
                         "máximo dos y 60 MB. Fechas obligatorias inclusivas; filtros repetibles. "
                         "Devuelve resumen y detalle de parches; "
                         "no modifica ni conserva originales."
             )
async def conciliar(
    request: Request,
    principal: Annotated[Any, Principal],
    report: ReportDep,
    fecha_inicial: Annotated[date, Query()],
    fecha_final: Annotated[date, Query()],
    sedes: Annotated[list[int] | None, Query()] = None,
    empresas: Annotated[list[int] | None, Query()] = None,
    lineas: Annotated[list[int] | None, Query()] = None,
) -> Response:
    filters = ReportFilter(fecha_inicial, fecha_final, tuple(sedes or ()),
                           tuple(empresas or ()), tuple(lineas or ()))
    content = bytearray()
    async for block in request.stream():
        if len(content) + len(block) > MAX_RECONCILIATION_BYTES:
            raise HTTPException(413, "El cuerpo excede el límite de 60 MB.")
        content.extend(block)
    try:
        body = ReconciliationBody.model_validate_json(content)
    except ValidationError as exc:
        raise RequestValidationError([
            error | {"loc": ("body", *error["loc"])} for error in exc.errors()
        ]) from exc
    result = await Reconciliation(report).build(
        [file.model_dump() for file in body.archivos], filters,
    )
    return Response(content=_json(result), media_type="application/json",
                    headers={"Cache-Control": "no-store"})


@router.post(
    "/procesar", summary="Procesar un JSON de régimen sin conservarlo",
    description=(
        "JSON crudo, máximo 25 MB. Valida y aplana en una sola pasada y devuelve las cuatro "
        "tablas. No guarda nada en el servidor."
    ),
)
async def procesar(
    request: Request,
    principal: Annotated[Any, Principal],
    regimen: Annotated[Literal["subsidiado", "contributivo"], Query()],
    nombre: Annotated[str, Query(min_length=1, max_length=255)],
) -> Response:
    content = bytearray()
    async for block in request.stream():
        if len(content) + len(block) > sivigila_json.MAX_UPLOAD_BYTES:
            raise HTTPException(413, "El archivo excede el límite de 25 MB.")
        content.extend(block)
    result = await asyncio.to_thread(
        sivigila_json.process_document, bytes(content), regimen, nombre
    )
    return Response(
        content=_json(result), media_type="application/json",
        headers={"Cache-Control": "no-store"},
    )


@router.post(
    "/exportar", summary="Exportar una tabla procesada (CSV o Excel)",
    description=(
        "Recibe las filas ya procesadas en el cuerpo; no consulta nada del servidor. "
        "Columnas solo de tipo text; valores originales sin alteración."
    ),
)
async def exportar(body: ExportBody, principal: Annotated[Any, Principal]) -> StreamingResponse:
    ids = [column.id for column in body.columnas]
    if len(set(ids)) != len(ids):
        raise InvalidReportFilter("No se permiten columnas duplicadas.")
    for row in body.filas:
        if any(key not in ids for key in row):
            raise InvalidReportFilter("Las filas contienen columnas no declaradas.")
    columns = [ExportColumn(column.id, column.type) for column in body.columnas]

    async def chunks() -> AsyncIterator[list[dict[str, Any]]]:
        yield body.filas

    writer, media_type, extension = WRITERS[body.formato]
    return StreamingResponse(
        writer(columns, chunks()), media_type=media_type,
        headers={
            "Content-Disposition": f'attachment; filename="sivigila-{body.tabla}.{extension}"',
            "Cache-Control": "no-store",
        },
    )


class UnifiedExportBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    secciones: list[ExportBody] = Field(min_length=1, max_length=4)


SHEET_NAMES = {"transaccion": "Transacción", "usuarios": "Usuarios", "consultas": "Consultas", "procedimientos": "Procedimientos"}


async def _one_chunk(rows: list[dict[str, Any]]) -> AsyncIterator[list[dict[str, Any]]]:
    yield rows


@router.post("/exportar-unido", summary="Exportar pestañas unidas en un libro Excel",
             description="Un libro .xlsx con una hoja por tabla (Transacción, Usuarios, Consultas, Procedimientos).")
async def exportar_unido(body: UnifiedExportBody, principal: Annotated[Any, Principal]) -> StreamingResponse:
    if any(section.formato != "xlsx" for section in body.secciones):
        raise InvalidReportFilter("Las exportaciones unidas solo están disponibles en Excel.")
    if len({section.tabla for section in body.secciones}) != len(body.secciones):
        raise InvalidReportFilter("Cada tabla puede aparecer una sola vez.")
    sections = []
    for section in body.secciones:
        ids = [column.id for column in section.columnas]
        if len(set(ids)) != len(ids):
            raise InvalidReportFilter("No se permiten columnas duplicadas.")
        for row in section.filas:
            if any(key not in ids for key in row):
                raise InvalidReportFilter("Las filas contienen columnas no declaradas.")
        columns = [ExportColumn(column.id, column.type) for column in section.columnas]
        sections.append((SHEET_NAMES[section.tabla], columns, _one_chunk(section.filas)))
    return StreamingResponse(
        xlsx_book_stream(sections),
        media_type=WRITERS["xlsx"][1],
        headers={
            "Content-Disposition": 'attachment; filename="sivigila-json-unido.xlsx"',
            "Cache-Control": "no-store",
        },
    )


def _json(value: Any) -> bytes:
    return json.dumps(value, ensure_ascii=False).encode("utf-8")
