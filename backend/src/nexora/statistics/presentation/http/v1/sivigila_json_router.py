"""API de importación de Notificación SIVIGILA JSON."""

from collections.abc import Callable
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from nexora.identity_access.application.dto.auth import AuthenticatedPrincipal
from nexora.identity_access.presentation.http.v1.dependencies.auth import require_permission
from nexora.statistics.application import sivigila_json
from nexora.statistics.application.sivigila_json import DuplicateImport, SivigilaJsonStore

PERMISSION = "statistics.administrative.sivigila_json.view"


def create_sivigila_json_router(*, provider: Callable[..., SivigilaJsonStore]) -> APIRouter:
    router = APIRouter(prefix="/statistics/administrative/sivigila-json", tags=["estadistica"])
    Store = Annotated[SivigilaJsonStore, Depends(provider)]
    Principal = Annotated[AuthenticatedPrincipal, Depends(require_permission(PERMISSION))]

    @router.get("", summary="Estado de importación por régimen")
    async def status(principal: Principal, store: Store) -> dict[str, dict[str, Any] | None]:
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
        principal: Principal,
        store: Store,
        regimen: Literal["subsidiado", "contributivo"],
        nombre: Annotated[str, Query(min_length=1, max_length=255)],
    ) -> dict[str, Any]:
        content = bytearray()
        async for block in request.stream():
            if len(content) + len(block) > sivigila_json.MAX_UPLOAD_BYTES:
                raise HTTPException(413, "El archivo excede el límite de 25 MB.")
            content.extend(block)
        try:
            return await store.load(str(principal.user.id), regimen, nombre, bytes(content))
        except DuplicateImport as exc:
            raise HTTPException(409, str(exc)) from exc

    return router
