"""API sin estado de Notificación SIVIGILA JSON: procesa y exporta sin conservar nada."""

import asyncio
import json
from collections.abc import AsyncIterator
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field

from nexora.identity_access.presentation.http.v1.dependencies.auth import require_permission
from nexora.shared_kernel.export import ExportColumn
from nexora.shared_kernel.export_writers import WRITERS
from nexora.statistics.application import sivigila_json
from nexora.statistics.domain.filters import InvalidReportFilter

PERMISSION = "statistics.administrative.sivigila_json.view"
TABLES = ("transaccion", "usuarios", "consultas", "procedimientos")
MAX_EXPORT_ROWS = 200_000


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


def _json(value: Any) -> bytes:
    return json.dumps(value, ensure_ascii=False).encode("utf-8")
