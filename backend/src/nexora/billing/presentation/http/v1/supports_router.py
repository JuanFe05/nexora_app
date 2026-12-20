"""Support delivery (Envío de Soportes). Raw PDF bodies, like the statistics uploads."""

from collections.abc import Mapping
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request
from fastapi.responses import Response
from pydantic import BaseModel

from nexora.billing.application.ports import Catalog
from nexora.billing.application.queries import presented_record
from nexora.billing.application.supports import SupportError, SupportService, eligibility
from nexora.billing.infrastructure.repositories.storage import SqlAlchemyStorageRepository
from nexora.billing.infrastructure.repositories.supports import KINDS, Kind, SupportRepository
from nexora.document_storage.infrastructure.factory import build_document_storage
from nexora.identity_access.application.dto.auth import AuthenticatedPrincipal
from nexora.identity_access.presentation.http.v1.dependencies.auth import (
    ContainerDep,
    SessionDep,
    require_permission,
)

supports_router = APIRouter(prefix="/billing/supports", tags=["facturacion"])
_VIEW = "facturacion.soportes.ver"
_UPLOAD = "facturacion.soportes.cargar"
_DELETE = "facturacion.soportes.eliminar"
KindPath = Annotated[str, Path(description="admision | transaccion")]


class SupportItem(BaseModel):
    id: UUID
    tipo_soporte: str
    consecutivo: int
    nombre_archivo: str
    tamano_bytes: int
    fecha_envio: str | None = None
    usuario_envia: str | None = None


class SupportRecord(BaseModel):
    id: UUID
    tipo: str
    numero: str
    fecha: str | None
    numero_factura: str | None
    empresa: str
    tipo_documento: str
    numero_documento: str
    paciente: str
    estado_origen: str | None
    estado_gestion: str
    fecha_entrega_soportes: str | None
    usuario_envia: str | None
    elegible: bool
    motivo_no_elegible: str | None
    limite_bytes: int
    soportes: list[SupportItem]


def _kind(slug: str) -> Kind:
    kind = KINDS.get(slug)
    if kind is None:
        raise HTTPException(404, "Tipo de registro no válido.")
    return kind


async def get_service(container: ContainerDep, session: SessionDep) -> SupportService:
    settings = container.settings
    config = await SqlAlchemyStorageRepository(session).get()
    return SupportService(
        SupportRepository(session),
        storage=build_document_storage(settings),
        root=config.root_path if config else None,
        patterns=config.patterns if config else None,
        max_bytes=settings.billing_support_max_bytes,
        now=container.clock.now,
    )


ServiceDep = Annotated[SupportService, Depends(get_service)]


def _fail(error: SupportError) -> HTTPException:
    return HTTPException(error.status, error.message)


async def _build(
    kind: Kind, record: Mapping[str, object], repo: SupportRepository, limit: int
) -> dict[str, object]:
    supports = await repo.list_supports(kind, record["id"])  # type: ignore[arg-type]
    reason = eligibility(record, kind.slug)
    shown = presented_record(
        record, Catalog.TRANSACTIONS if kind.slug == "transaccion" else Catalog.ADMISSIONS
    )
    iso = lambda value: value.isoformat() if value else None  # noqa: E731
    return {
        **{
            k: shown[k]
            for k in (
                "id",
                "numero",
                "numero_factura",
                "empresa",
                "tipo_documento",
                "numero_documento",
                "paciente",
                "estado_origen",
                "estado_gestion",
                "usuario_envia",
            )
        },
        "tipo": kind.slug,
        "fecha": iso(record["fecha"]),
        "fecha_entrega_soportes": iso(record["fecha_entrega_soportes"]),
        "elegible": reason is None,
        "motivo_no_elegible": reason,
        "limite_bytes": limit,
        "soportes": [{**s, "fecha_envio": iso(s["fecha_envio"])} for s in supports],
    }


@supports_router.get(
    "/search",
    dependencies=[Depends(require_permission(_VIEW))],
    response_model=SupportRecord,
    responses={404: {"description": "No existe el registro"}},
    summary="Buscar una admisión o transacción (solo PostgreSQL de NEXORA)",
)
async def search(
    tipo: Annotated[str, Query()],
    numero: Annotated[str, Query(min_length=1, max_length=50)],
    session: SessionDep,
    container: ContainerDep,
) -> dict[str, object]:
    kind = _kind(tipo)
    repo = SupportRepository(session)
    record = await repo.find_record(kind, number=numero.strip())
    if record is None:
        raise HTTPException(404, "No se encontró el registro indicado.")
    return await _build(kind, record, repo, container.settings.billing_support_max_bytes)


@supports_router.get(
    "/{tipo}/{record_id}",
    dependencies=[Depends(require_permission(_VIEW))],
    response_model=SupportRecord,
    summary="Refrescar el registro y sus soportes",
)
async def get_record(
    tipo: KindPath, record_id: UUID, session: SessionDep, container: ContainerDep
) -> dict[str, object]:
    kind = _kind(tipo)
    repo = SupportRepository(session)
    record = await repo.find_record(kind, record_id=record_id)
    if record is None:
        raise HTTPException(404, "No se encontró el registro indicado.")
    return await _build(kind, record, repo, container.settings.billing_support_max_bytes)


@supports_router.post(
    "/{tipo}/{record_id}/files",
    status_code=201,
    summary="Enviar un soporte PDF (cuerpo crudo application/pdf); reemplaza el existente",
)
async def upload(
    tipo: KindPath,
    record_id: UUID,
    request: Request,
    service: ServiceDep,
    session: SessionDep,
    principal: Annotated[AuthenticatedPrincipal, Depends(require_permission(_UPLOAD))],
    soporte: Annotated[str, Query(min_length=2, max_length=10)],
    nombre: Annotated[str, Query(min_length=1, max_length=255)] = "soporte.pdf",
    entregar: Annotated[
        bool,
        Query(description=(
            "true: requiere todos los soportes obligatorios; false: guarda sin cerrar el lote"
        )),
    ] = True,
) -> dict[str, object]:
    kind = _kind(tipo)
    mime = request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
    if mime != "application/pdf":
        raise HTTPException(415, "Solo se permiten archivos PDF.")
    content = bytearray()
    async for block in request.stream():
        if len(content) + len(block) > service.max_bytes:
            raise HTTPException(
                413,
                f"El archivo supera el tamaño máximo permitido de "
                f"{service.max_bytes // (1024 * 1024)} MB.",
            )
        content.extend(block)
    try:
        result = await service.upload(
            kind,
            record_id,
            soporte.upper(),
            nombre,
            bytes(content),
            principal.user.id,
            deliver=entregar,
        )
        await session.commit()
    except SupportError as error:
        await session.rollback()
        raise _fail(error) from None
    return dict(result)


@supports_router.post(
    "/{tipo}/{record_id}/deliver",
    status_code=204,
    summary="Cerrar el lote: requiere todos los soportes obligatorios almacenados",
)
async def deliver(
    tipo: KindPath,
    record_id: UUID,
    service: ServiceDep,
    session: SessionDep,
    principal: Annotated[AuthenticatedPrincipal, Depends(require_permission(_UPLOAD))],
) -> None:
    try:
        await service.deliver(_kind(tipo), record_id, principal.user.id)
        await session.commit()
    except SupportError as error:
        await session.rollback()
        raise _fail(error) from None


@supports_router.get(
    "/{tipo}/{record_id}/files/{support_id}",
    dependencies=[Depends(require_permission(_VIEW))],
    response_class=Response,
    summary="Ver o descargar un soporte almacenado",
)
async def download(
    tipo: KindPath, record_id: UUID, support_id: UUID, service: ServiceDep
) -> Response:
    try:
        content, name = await service.read(_kind(tipo), record_id, support_id)
    except SupportError as error:
        raise _fail(error) from None
    return Response(
        content,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{name}"'},
    )


@supports_router.delete(
    "/{tipo}/{record_id}/files/{support_id}",
    status_code=204,
    summary="Eliminar un soporte almacenado",
)
async def delete(
    tipo: KindPath,
    record_id: UUID,
    support_id: UUID,
    service: ServiceDep,
    session: SessionDep,
    principal: Annotated[AuthenticatedPrincipal, Depends(require_permission(_DELETE))],
) -> None:
    try:
        await service.delete(_kind(tipo), record_id, support_id, principal.user.id)
        await session.commit()
    except SupportError as error:
        await session.rollback()
        raise _fail(error) from None
