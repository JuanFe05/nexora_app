"""API de importación de Notificación SIVIGILA JSON."""

from collections.abc import Callable
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.responses import StreamingResponse

from nexora.identity_access.application.dto.auth import AuthenticatedPrincipal
from nexora.identity_access.presentation.http.v1.dependencies.auth import require_permission
from nexora.shared_kernel.export_writers import WRITERS
from nexora.statistics.application import sivigila_json
from nexora.statistics.application.sivigila_json import DuplicateImport, SivigilaJsonStore
from nexora.statistics.domain.filters import InvalidReportFilter
from nexora.statistics.presentation.http.v1.report_router import _parse_column

PERMISSION = "statistics.administrative.sivigila_json.view"


def create_sivigila_json_router(*, provider: Callable[..., SivigilaJsonStore]) -> APIRouter:
    router = APIRouter(prefix="/statistics/administrative/sivigila-json", tags=["estadistica"])
    Store = Annotated[SivigilaJsonStore, Depends(provider)]
    Principal = Annotated[AuthenticatedPrincipal, Depends(require_permission(PERMISSION))]

    @router.get("", summary="Estado de importación por régimen")
    async def status(
        response: Response, principal: Principal, store: Store
    ) -> dict[str, dict[str, Any] | None]:
        response.headers["Cache-Control"] = "no-store"
        return store.status(str(principal.user.id))

    @router.post(
        "/{regimen}", summary="Importar JSON de un régimen",
        description=(
            "JSON crudo, sin multipart; máximo 25 MB; exige numDocumentoIdObligado, numFactura "
            "y usuarios. Se conserva 30 min en memoria. Contenido repetido: 409."
        ),
    )
    async def load(
        request: Request,
        response: Response,
        principal: Principal,
        store: Store,
        regimen: Literal["subsidiado", "contributivo"],
        nombre: Annotated[str, Query(min_length=1, max_length=255)],
    ) -> dict[str, Any]:
        response.headers["Cache-Control"] = "no-store"
        content = bytearray()
        async for block in request.stream():
            if len(content) + len(block) > sivigila_json.MAX_UPLOAD_BYTES:
                raise HTTPException(413, "El archivo excede el límite de 25 MB.",
                                    headers={"Cache-Control": "no-store"})
            content.extend(block)
        try:
            return await store.load(str(principal.user.id), regimen, nombre, bytes(content))
        except DuplicateImport as exc:
            raise HTTPException(409, str(exc), headers={"Cache-Control": "no-store"}) from exc

    @router.delete("", status_code=204, summary="Limpiar ambos regímenes del usuario")
    async def clear(principal: Principal, store: Store) -> Response:
        store.clear(str(principal.user.id))
        return Response(status_code=204, headers={"Cache-Control": "no-store"})

    def tables(
        store: SivigilaJsonStore, principal: AuthenticatedPrincipal
    ) -> dict[str, Any]:
        result = store.data(str(principal.user.id))
        if result is None:
            raise HTTPException(
                404, "No se ha importado ningún archivo.",
                headers={"Cache-Control": "no-store"},
            )
        return result

    @router.get("/datos", summary="Consultar las cuatro tablas procesadas")
    async def data(
        response: Response, principal: Principal, store: Store,
    ) -> dict[str, Any]:
        response.headers["Cache-Control"] = "no-store"
        return tables(store, principal)

    @router.get("/export", summary="Exportar una tabla (CSV o Excel)",
                description="columnas repite id:text; conserva los valores originales.")
    async def export(
        principal: Principal, store: Store,
        tabla: Literal["transaccion", "usuarios", "consultas", "procedimientos"],
        formato: Literal["csv", "xlsx"],
        columnas: Annotated[list[str], Query(min_length=1)],
    ) -> StreamingResponse:
        table = tables(store, principal)[tabla]
        parsed = [_parse_column(raw) for raw in columnas]
        known = {c["id"] for c in table["columns"]}
        if (len({c.id for c in parsed}) != len(parsed)
                or any(c.id not in known or c.type != "text" for c in parsed)):
            raise InvalidReportFilter(
                "Columnas desconocidas, duplicadas o tipo inválido; usa text."
            )

        async def chunks():
            yield table["rows"]

        writer, media_type, extension = WRITERS[formato]
        return StreamingResponse(writer(parsed, chunks()), media_type=media_type, headers={
            "Content-Disposition": f'attachment; filename="sivigila-{tabla}.{extension}"',
            "Cache-Control": "no-store",
        })

    return router
