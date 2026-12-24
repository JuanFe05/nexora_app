"""Administration of the support storage root. Paths never leave this permission boundary."""

import asyncio
from collections.abc import Mapping
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field

from nexora.billing.application.storage import (
    STORAGE_NAME,
    InvalidStoragePathError,
    PathPatterns,
    validate_patterns,
)
from nexora.billing.infrastructure.repositories.storage import SqlAlchemyStorageRepository
from nexora.document_storage.domain.location import InvalidLocationError
from nexora.document_storage.domain.ports import AccessStatus, StorageUnavailableError
from nexora.document_storage.infrastructure.factory import build_document_storage
from nexora.identity_access.application.dto.auth import AuthenticatedPrincipal
from nexora.identity_access.presentation.http.v1.dependencies.auth import (
    ContainerDep,
    SessionDep,
    require_permission,
)

storage_router = APIRouter(prefix="/billing/storage", tags=["facturacion"])
_VIEW = "facturacion.almacenamiento.ver"
_MANAGE = "facturacion.almacenamiento.gestionar"


class StorageWrite(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    ruta_raiz: str = Field(max_length=500)
    carpeta_admisiones: str | None = Field(default=None, max_length=120)
    patron_admisiones: str | None = Field(default=None, max_length=300)
    carpeta_transacciones: str | None = Field(default=None, max_length=120)
    patron_transacciones: str | None = Field(default=None, max_length=300)
    carpeta_correcciones: str | None = Field(default=None, max_length=120)


class StorageResponse(BaseModel):
    nombre: str
    ruta_raiz: str | None
    recurso_compartido: str | None = None
    carpeta_destino: str | None = None
    estado: str
    disponible: bool
    mensaje: str
    fecha_actualizacion: datetime | None
    usuario_actualiza: str | None
    carpeta_admisiones: str
    patron_admisiones: str
    carpeta_transacciones: str
    patron_transacciones: str
    carpeta_correcciones: str


class FolderItem(BaseModel):
    nombre: str
    ruta: str


class FolderListing(BaseModel):
    carpetas: list[FolderItem]


def _pattern_fields(patterns: PathPatterns) -> dict[str, str]:
    return {
        "carpeta_correcciones": patterns.correction_folder,
        "carpeta_admisiones": patterns.admissions_folder,
        "patron_admisiones": patterns.admissions_pattern,
        "carpeta_transacciones": patterns.transactions_folder,
        "patron_transacciones": patterns.transactions_pattern,
    }


def _merge_patterns(body: StorageWrite, current: PathPatterns) -> PathPatterns:
    """Body values override the current ones; omitted fields keep them. Always validated."""
    return validate_patterns(
        PathPatterns(
            body.carpeta_admisiones or current.admissions_folder,
            body.patron_admisiones or current.admissions_pattern,
            body.carpeta_transacciones or current.transactions_folder,
            body.patron_transacciones or current.transactions_pattern,
            body.carpeta_correcciones or current.correction_folder,
        )
    )


class StorageValidation(BaseModel):
    valida: bool
    mensaje: str
    estado: str


async def _validate(raw: str, container: ContainerDep):  # noqa: ANN202
    """(canonical location or None, validation) of a path, probing the real destination."""
    storage = build_document_storage(container.settings)
    location, report = await asyncio.to_thread(storage.check_raw, raw)
    return location, StorageValidation(
        valida=report.ok, mensaje=report.message, estado=report.status.value
    )


def _paths(location) -> dict[str, object]:  # noqa: ANN001
    return {
        "ruta_raiz": location.text,
        "recurso_compartido": location.share_path,
        "carpeta_destino": location.folder or None,
    }


@storage_router.get(
    "",
    dependencies=[Depends(require_permission(_VIEW))],
    response_model=StorageResponse,
    summary="Consultar la ruta de almacenamiento de soportes",
)
async def get_storage(container: ContainerDep, session: SessionDep) -> Mapping[str, object]:
    config = await SqlAlchemyStorageRepository(session).get()
    fields = _pattern_fields(config.patterns if config else PathPatterns())
    base = {
        "nombre": config.name if config else STORAGE_NAME,
        "fecha_actualizacion": config.updated_at if config else None,
        "usuario_actualiza": config.updated_by if config else None,
        **fields,
    }
    unset = {
        "ruta_raiz": None,
        "recurso_compartido": None,
        "carpeta_destino": None,
        "estado": AccessStatus.NOT_CONFIGURED.value,
        "disponible": False,
    }
    if config is None:
        return {
            **base,
            **unset,
            "mensaje": "Aún no se ha configurado la ruta de almacenamiento.",
        }
    location, result = await _validate(config.root_path, container)
    if location is None:  # a value saved by an older version that is no longer a valid UNC path
        return {
            **base,
            **unset,
            "mensaje": "La ruta guardada anteriormente ya no es válida. "
            "Configure una ruta de red UNC (\\\\servidor\\recurso\\carpeta).",
        }
    return {
        **base,
        **_paths(location),
        "estado": result.estado,
        "disponible": result.valida,
        "mensaje": result.mensaje,
    }


@storage_router.get(
    "/folders",
    dependencies=[Depends(require_permission(_MANAGE))],
    response_model=FolderListing,
    responses={422: {"description": "Ruta no válida o carpeta no accesible"}},
    summary="Listar carpetas (solo directorios) de una ruta de red",
)
async def browse_folders(
    container: ContainerDep, ruta: Annotated[str | None, Query(max_length=500)] = None
) -> dict[str, object]:
    storage = build_document_storage(container.settings)
    if not ruta or not ruta.strip():
        return {"carpetas": [{"nombre": root, "ruta": root} for root in storage.local_roots]}
    try:
        location = storage.parse(ruta)
        names = await asyncio.to_thread(storage.list_folders, location)
    except InvalidLocationError as exc:
        raise HTTPException(422, str(exc)) from None
    except StorageUnavailableError as exc:
        raise HTTPException(422, exc.report.message) from None
    return {"carpetas": [{"nombre": n, "ruta": location.child(n).text} for n in names]}


@storage_router.post(
    "/validate",
    dependencies=[Depends(require_permission(_MANAGE))],
    response_model=StorageValidation,
    summary="Probar la conexión con una ruta sin guardarla",
)
async def validate_storage(
    body: StorageWrite, container: ContainerDep, session: SessionDep
) -> StorageValidation:
    config = await SqlAlchemyStorageRepository(session).get()
    try:
        _merge_patterns(body, config.patterns if config else PathPatterns())
    except InvalidStoragePathError as exc:
        return StorageValidation(valida=False, mensaje=str(exc), estado=AccessStatus.ERROR.value)
    return (await _validate(body.ruta_raiz, container))[1]


@storage_router.put(
    "",
    response_model=StorageResponse,
    responses={422: {"description": "Ruta no válida o no disponible"}},
    summary="Guardar la ruta de almacenamiento (no mueve archivos existentes)",
)
async def save_storage(
    body: StorageWrite,
    container: ContainerDep,
    session: SessionDep,
    principal: Annotated[AuthenticatedPrincipal, Depends(require_permission(_MANAGE))],
) -> Mapping[str, object]:
    location, result = await _validate(body.ruta_raiz, container)
    if location is None or not result.valida:
        raise HTTPException(422, result.mensaje)
    repository = SqlAlchemyStorageRepository(session)
    current = await repository.get()
    try:
        patterns = _merge_patterns(body, current.patterns if current else PathPatterns())
    except InvalidStoragePathError as exc:
        raise HTTPException(422, str(exc)) from None
    await repository.save(location.text, patterns, principal.user.id)
    await session.commit()
    config = await repository.get()
    if config is None:  # pragma: no cover - just written in this transaction
        raise HTTPException(500, "No se pudo guardar la configuración.")
    return {
        **_paths(location),
        "nombre": config.name,
        "estado": result.estado,
        "disponible": True,
        "mensaje": result.mensaje,
        "fecha_actualizacion": config.updated_at,
        "usuario_actualiza": config.updated_by,
        **_pattern_fields(config.patterns),
    }
