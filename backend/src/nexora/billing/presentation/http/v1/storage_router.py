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
    check_directory,
    list_folders,
    normalize_root,
    relative_to_share,
    share_of,
    validate_patterns,
)
from nexora.billing.infrastructure.repositories.storage import SqlAlchemyStorageRepository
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


class StorageResponse(BaseModel):
    nombre: str
    ruta_raiz: str | None
    recurso_compartido: str | None = None
    carpeta_destino: str | None = None
    recursos_autorizados: bool = True
    disponible: bool
    mensaje: str
    fecha_actualizacion: datetime | None
    usuario_actualiza: str | None
    carpeta_admisiones: str
    patron_admisiones: str
    carpeta_transacciones: str
    patron_transacciones: str


class FolderItem(BaseModel):
    nombre: str
    ruta: str


class FolderListing(BaseModel):
    carpetas: list[FolderItem]


def _pattern_fields(patterns: PathPatterns) -> dict[str, str]:
    return {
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
        )
    )


def _paths(root: str, allowed: tuple[str, ...]) -> dict[str, object]:
    share = share_of(root, allowed)
    return {
        "ruta_raiz": root,
        "recurso_compartido": share,
        "carpeta_destino": relative_to_share(root, share) if share else None,
        "recursos_autorizados": bool(allowed),
    }


class StorageValidation(BaseModel):
    valida: bool
    mensaje: str


def _validate(raw: str, allowed: tuple[str, ...]) -> tuple[str | None, StorageValidation]:
    try:
        root = normalize_root(raw, allowed)
    except InvalidStoragePathError as exc:
        return None, StorageValidation(valida=False, mensaje=str(exc))
    check = check_directory(root, share_of(root, allowed))
    return root, StorageValidation(valida=check.valid, mensaje=check.message)


@storage_router.get(
    "",
    dependencies=[Depends(require_permission(_VIEW))],
    response_model=StorageResponse,
    summary="Consultar la ruta de almacenamiento de soportes",
)
async def get_storage(container: ContainerDep, session: SessionDep) -> Mapping[str, object]:
    settings = container.settings
    config = await SqlAlchemyStorageRepository(session).get()
    allowed = settings.billing_storage_allowed_roots
    root = config.root_path if config else settings.billing_storage_default_root
    if not root:
        return {
            "nombre": STORAGE_NAME,
            "ruta_raiz": None,
            "recurso_compartido": None,
            "carpeta_destino": None,
            "recursos_autorizados": bool(allowed),
            "disponible": False,
            "mensaje": (
                "Aún no se ha configurado la ruta de almacenamiento."
                if allowed
                else "No hay recursos compartidos autorizados. Configure primero el acceso "
                "al recurso compartido desde el servidor."
            ),
            "fecha_actualizacion": None,
            "usuario_actualiza": None,
            **_pattern_fields(config.patterns if config else PathPatterns()),
        }
    _, result = _validate(root, allowed)
    return {
        **_paths(root, allowed),
        "nombre": config.name if config else STORAGE_NAME,
        "disponible": result.valida,
        "mensaje": result.mensaje,
        "fecha_actualizacion": config.updated_at if config else None,
        "usuario_actualiza": config.updated_by if config else None,
        **_pattern_fields(config.patterns if config else PathPatterns()),
    }


@storage_router.get(
    "/folders",
    dependencies=[Depends(require_permission(_MANAGE))],
    response_model=FolderListing,
    responses={422: {"description": "Carpeta fuera del almacenamiento autorizado"}},
    summary="Listar carpetas (solo directorios) dentro de los recursos autorizados",
)
async def browse_folders(
    container: ContainerDep, ruta: Annotated[str | None, Query(max_length=500)] = None
) -> dict[str, object]:
    allowed = container.settings.billing_storage_allowed_roots
    try:
        folders = await asyncio.to_thread(list_folders, ruta.strip() if ruta else None, allowed)
    except InvalidStoragePathError as exc:
        raise HTTPException(422, str(exc)) from None
    return {"carpetas": [{"nombre": name, "ruta": path} for name, path in folders]}


@storage_router.post(
    "/validate",
    dependencies=[Depends(require_permission(_MANAGE))],
    response_model=StorageValidation,
    summary="Validar una ruta raíz sin guardarla",
)
async def validate_storage(
    body: StorageWrite, container: ContainerDep, session: SessionDep
) -> StorageValidation:
    config = await SqlAlchemyStorageRepository(session).get()
    try:
        _merge_patterns(body, config.patterns if config else PathPatterns())
    except InvalidStoragePathError as exc:
        return StorageValidation(valida=False, mensaje=str(exc))
    return _validate(body.ruta_raiz, container.settings.billing_storage_allowed_roots)[1]


@storage_router.put(
    "",
    response_model=StorageResponse,
    responses={422: {"description": "Ruta no válida o no disponible"}},
    summary="Guardar la ruta raíz de almacenamiento (no mueve archivos existentes)",
)
async def save_storage(
    body: StorageWrite,
    container: ContainerDep,
    session: SessionDep,
    principal: Annotated[AuthenticatedPrincipal, Depends(require_permission(_MANAGE))],
) -> Mapping[str, object]:
    root, result = _validate(body.ruta_raiz, container.settings.billing_storage_allowed_roots)
    if root is None or not result.valida:
        raise HTTPException(422, result.mensaje)
    repository = SqlAlchemyStorageRepository(session)
    current = await repository.get()
    try:
        patterns = _merge_patterns(body, current.patterns if current else PathPatterns())
    except InvalidStoragePathError as exc:
        raise HTTPException(422, str(exc)) from None
    await repository.save(root, patterns, principal.user.id)
    await session.commit()
    config = await repository.get()
    if config is None:  # pragma: no cover - just written in this transaction
        raise HTTPException(500, "No se pudo guardar la configuración.")
    return {
        **_paths(config.root_path, container.settings.billing_storage_allowed_roots),
        "nombre": config.name,
        "disponible": True,
        "mensaje": result.mensaje,
        "fecha_actualizacion": config.updated_at,
        "usuario_actualiza": config.updated_by,
        **_pattern_fields(config.patterns),
    }
