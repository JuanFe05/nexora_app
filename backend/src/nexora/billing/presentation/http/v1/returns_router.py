"""Documentary returns (Devoluciones): auxiliar creates/reviews, advisor corrects and resends."""

from __future__ import annotations

from datetime import date
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import Response
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import select

from nexora.billing.application.returns import ReturnError, ReturnService
from nexora.billing.infrastructure.persistence.models import ReturnReasonModel
from nexora.billing.infrastructure.repositories.returns import (
    VIEWS,
    ReturnFilters,
    ReturnRepository,
)
from nexora.billing.infrastructure.repositories.storage import SqlAlchemyStorageRepository
from nexora.billing.infrastructure.repositories.supports import KINDS, Kind, SupportRepository
from nexora.document_storage.infrastructure.factory import build_document_storage
from nexora.identity_access.application.dto.auth import AuthenticatedPrincipal
from nexora.identity_access.presentation.http.v1.dependencies.auth import (
    ContainerDep,
    SessionDep,
    require_any_permission,
    require_permission,
)

returns_router = APIRouter(prefix="/billing/returns", tags=["facturacion"])
CREATE = "facturacion.devoluciones.crear"
CORRECT = "facturacion.devoluciones.corregir"
REASSIGN = "facturacion.devoluciones.reasignar"
_AUXILIAR_VIEWS = {"creadas", "historial"}
_ADVISOR_VIEWS = {"mias", "gestionadas"}
Anyone = Annotated[AuthenticatedPrincipal, Depends(require_any_permission(CREATE, CORRECT))]
Auxiliar = Annotated[AuthenticatedPrincipal, Depends(require_permission(CREATE))]
Advisor = Annotated[AuthenticatedPrincipal, Depends(require_permission(CORRECT))]


class NewReturnIn(BaseModel):
    motivos: list[UUID] = Field(min_length=1)
    observacion: str = Field(max_length=2000)


class EditIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    motivos: list[UUID] | None = Field(default=None, min_length=1)
    observacion: str | None = Field(default=None, max_length=2000)
    id_asesor: UUID | None = None

    @model_validator(mode="after")
    def reject_nulls(self):
        if any(getattr(self, field) is None for field in self.model_fields_set):
            raise ValueError("Los campos enviados no pueden ser nulos.")
        return self


class CreateIn(NewReturnIn):
    tipo: str
    id_registro: UUID


def _kind(slug: str) -> Kind:
    kind = KINDS.get(slug)
    if kind is None:
        raise HTTPException(404, "Tipo de registro no válido.")
    return kind


async def get_service(container: ContainerDep, session: SessionDep) -> ReturnService:
    settings = container.settings
    config = await SqlAlchemyStorageRepository(session).get()
    supports = SupportRepository(session)
    return ReturnService(
        ReturnRepository(session),
        supports,
        storage=build_document_storage(settings),
        root=config.root_path if config else None,
        patterns=config.patterns if config else None,
        max_bytes=settings.billing_support_max_bytes,
        now=container.clock.now,
    )


ServiceDep = Annotated[ReturnService, Depends(get_service)]


def _fail(error: ReturnError) -> HTTPException:
    return HTTPException(error.status, error.message)


def _is_advisor(principal: AuthenticatedPrincipal) -> bool:
    """A user who cannot create returns only ever sees the ones assigned to them."""
    return not principal.has_permission(CREATE)


def _is_supervisor(principal: AuthenticatedPrincipal) -> bool:
    """The administrator supervises every advisor's returns instead of only their own."""
    return "ADMINISTRADOR" in principal.roles


def _iso(value: Any) -> Any:
    return value.isoformat() if hasattr(value, "isoformat") else value


def _plain(data: Any) -> Any:
    if isinstance(data, dict):
        return {k: _plain(v) for k, v in data.items()}
    if isinstance(data, list):
        return [_plain(v) for v in data]
    return _iso(data)


@returns_router.get("/reasons", summary="Motivos de devolución activos")
async def reasons(session: SessionDep, _: Auxiliar) -> list[dict[str, object]]:
    rows = await session.execute(
        select(ReturnReasonModel.id, ReturnReasonModel.code, ReturnReasonModel.name)
        .where(ReturnReasonModel.active.is_(True))
        .order_by(ReturnReasonModel.name)
    )
    return [{"id": str(r.id), "codigo": r.code, "nombre": r.name} for r in rows]


@returns_router.get("/lookup", summary="Consultar un registro y sus soportes enviados")
async def lookup(
    tipo: Annotated[str, Query()],
    numero: Annotated[str, Query(min_length=1, max_length=50)],
    service: ServiceDep,
    _: Auxiliar,
) -> dict[str, Any]:
    kind = _kind(tipo)
    try:
        found = await service.lookup(kind, numero.strip())
    except ReturnError as error:
        raise _fail(error) from None
    record = found["record"]
    return _plain(
        {
            "id": record["id"],
            "tipo": kind.slug,
            "numero": record["numero"],
            "fecha": record["fecha"],
            "numero_factura": record["numero_factura"],
            "empresa": record["empresa"],
            "tipo_documento": record["tipo_documento"],
            "numero_documento": record["numero_documento"],
            "paciente": record["paciente"],
            "usuario_envia": record["usuario_envia"],
            "estado_origen": record.get("estado_origen"),
            "fecha_entrega_soportes": record["fecha_entrega_soportes"],
            "soportes": [{**s, "estado": "Enviado"} for s in found["supports"]],
            "tipos_faltantes": found["missing_types"],
            "bloqueo": found["blocked_reason"],
        }
    )


@returns_router.post("", status_code=201, summary="Crear una devolución")
async def create(
    body: CreateIn, service: ServiceDep, session: SessionDep, principal: Auxiliar
) -> dict[str, str]:
    kind = _kind(body.tipo)
    try:
        row = await service.create(
            kind,
            body.id_registro,
            body.observacion,
            body.motivos,
            principal.user.id,
        )
        new_id = str(row.id)
        await session.commit()
    except ReturnError as error:
        await session.rollback()
        raise _fail(error) from None
    return {"id": new_id}


@returns_router.get("", summary="Listar devoluciones según la vista y el rol")
async def list_returns(
    principal: Anyone,
    session: SessionDep,
    vista: Annotated[str, Query()] = "creadas",
    tipo: Annotated[str | None, Query()] = None,
    numero: Annotated[str | None, Query(max_length=50)] = None,
    estado: Annotated[str | None, Query(max_length=15)] = None,
    asesor: Annotated[UUID | None, Query()] = None,
    empresa: Annotated[str | None, Query(max_length=200)] = None,
    desde: Annotated[date | None, Query()] = None,
    hasta: Annotated[date | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 10,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict[str, Any]:
    if vista not in VIEWS:
        raise HTTPException(422, "Vista no válida.")
    allowed = set(_AUXILIAR_VIEWS) if principal.has_permission(CREATE) else set()
    if principal.has_permission(CORRECT):
        allowed |= _ADVISOR_VIEWS
    if vista not in allowed:
        raise HTTPException(403, "No tiene permiso para esta vista.")
    supervisor = _is_supervisor(principal)
    record_type = None
    if tipo:
        record_type = _kind(tipo).record_type
    items, total = await ReturnRepository(session).list(
        ReturnFilters(
            view=vista,
            record_type=record_type,
            number=numero.strip() if numero else None,
            status=estado,
            assigned_to=asesor if (vista in _AUXILIAR_VIEWS or supervisor) else None,
            only_assigned_to=(
                principal.user.id if vista in _ADVISOR_VIEWS and not supervisor else None
            ),
            company=empresa,
            date_from=desde,
            date_to=hasta,
        ),
        limit=limit,
        offset=offset,
    )
    return {"items": _plain(items), "total": total, "limit": limit, "offset": offset}


@returns_router.get("/counts", summary="Contadores de cada vista visible para el usuario")
async def counts(principal: Anyone, session: SessionDep) -> dict[str, int]:
    repository = ReturnRepository(session)
    supervisor = _is_supervisor(principal)
    own = None if supervisor else principal.user.id
    result: dict[str, int] = {}
    if principal.has_permission(CREATE):
        result |= {k: v for k, v in (await repository.counts()).items() if k in _AUXILIAR_VIEWS}
    if principal.has_permission(CORRECT):
        result |= {
            k: v
            for k, v in (await repository.counts(only_assigned_to=own)).items()
            if k in _ADVISOR_VIEWS
        }
    return result


@returns_router.get("/advisors", summary="Asesores responsables para filtrar")
async def advisors(principal: Anyone, session: SessionDep) -> list[dict[str, Any]]:
    if not (principal.has_permission(CREATE) or _is_supervisor(principal)):
        raise HTTPException(403, "No tiene permiso para esta consulta.")
    return _plain(await ReturnRepository(session).advisors())


@returns_router.get("/assignable-advisors", summary="Asesores disponibles para reasignar")
async def assignable_advisors(
    session: SessionDep,
    _: Annotated[AuthenticatedPrincipal, Depends(require_permission(REASSIGN))],
) -> list[dict[str, Any]]:
    return _plain(await ReturnRepository(session).assignable_advisors())


@returns_router.patch("/{return_id}", summary="Editar una devolución")
async def edit(
    return_id: UUID, body: EditIn, service: ServiceDep,
    session: SessionDep, principal: Auxiliar,
) -> dict[str, Any]:
    if "id_asesor" in body.model_fields_set and not principal.has_permission(REASSIGN):
        raise HTTPException(403, "No tiene permiso para reasignar devoluciones.")
    try:
        row = await service.edit(
            return_id, principal.user.id, body.model_dump(exclude_unset=True)
        )
        result = {"id": str(row.id), "estado": row.status, "ciclo": row.cycle}
        await session.commit()
        return result
    except ReturnError as error:
        await session.rollback()
        raise _fail(error) from None


@returns_router.get("/{return_id}", summary="Detalle de una devolución")
async def detail(return_id: UUID, service: ServiceDep, principal: Anyone) -> dict[str, Any]:
    try:
        result = await service.detail(
            return_id, principal.user.id, advisor=_is_advisor(principal)
        )
        result["puede_editar"] = (
            result["estado"] in ("PENDIENTE", "EN_GESTION") and principal.has_permission(CREATE)
        )
        result["puede_reasignar"] = result["puede_editar"] and principal.has_permission(REASSIGN)
        return _plain(result)
    except ReturnError as error:
        raise _fail(error) from None


@returns_router.get("/{return_id}/history", summary="Todos los ciclos del registro")
async def history(return_id: UUID, service: ServiceDep, principal: Anyone) -> list[Any]:
    try:
        return _plain(
            await service.history(return_id, principal.user.id, advisor=_is_advisor(principal))
        )
    except ReturnError as error:
        raise _fail(error) from None


@returns_router.get(
    "/{return_id}/files/{version_id}", response_class=Response, summary="Ver una versión"
)
async def download(
    return_id: UUID, version_id: UUID, service: ServiceDep, principal: Anyone
) -> Response:
    try:
        content, name = await service.read_version(
            return_id, version_id, principal.user.id, advisor=_is_advisor(principal)
        )
    except ReturnError as error:
        raise _fail(error) from None
    return Response(
        content,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{name}"'},
    )


@returns_router.post(
    "/{return_id}/documents/{document_id}/file",
    status_code=201,
    summary="Cargar la corrección de un documento devuelto (cuerpo crudo application/pdf)",
)
async def upload_correction(
    return_id: UUID,
    document_id: UUID,
    request: Request,
    service: ServiceDep,
    session: SessionDep,
    principal: Advisor,
    nombre: Annotated[str, Query(min_length=1, max_length=255)] = "soporte.pdf",
) -> dict[str, Any]:
    return await _upload(
        request,
        service,
        session,
        lambda content: service.upload_correction(
            return_id, document_id, nombre, content, principal.user.id
        ),
    )


@returns_router.post(
    "/{return_id}/files",
    status_code=201,
    summary="Cargar una corrección por tipo de soporte (cuerpo crudo application/pdf)",
)
async def upload_by_type(
    return_id: UUID,
    request: Request,
    service: ServiceDep,
    session: SessionDep,
    principal: Advisor,
    soporte: Annotated[str, Query(min_length=1, max_length=10)],
    consecutivo: Annotated[int, Query()] = 1,
    nombre: Annotated[str, Query(min_length=1, max_length=255)] = "soporte.pdf",
) -> dict[str, Any]:
    return await _upload(
        request,
        service,
        session,
        lambda content: service.upload_by_type(
            return_id, soporte, nombre, content, principal.user.id, consecutivo
        ),
    )


async def _upload(
    request: Request, service: ReturnService, session: SessionDep, call: Any
) -> dict[str, Any]:
    mime = request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
    if mime != "application/pdf":
        raise HTTPException(415, "Solo se permiten archivos PDF.")
    content = bytearray()
    async for block in request.stream():
        if len(content) + len(block) > service.max_bytes:
            raise HTTPException(413, f"El archivo supera el tamaño máximo permitido de {service.max_bytes // (1024 * 1024)} MB.")
        content.extend(block)
    try:
        result = await call(bytes(content))
        await session.commit()
    except ReturnError as error:
        await session.rollback()
        raise _fail(error) from None
    return _plain(result)


async def _action(session: SessionDep, call: Any) -> dict[str, str]:
    try:
        row = await call
        result = {"id": str(row.id), "estado": row.status}
        await session.commit()
    except ReturnError as error:
        await session.rollback()
        raise _fail(error) from None
    return result


@returns_router.post("/{return_id}/resend", summary="Enviar nuevamente los soportes corregidos")
async def resend(
    return_id: UUID, service: ServiceDep, session: SessionDep, principal: Advisor
) -> dict[str, str]:
    return await _action(session, service.resend(return_id, principal.user.id))


@returns_router.post("/{return_id}/accept", summary="Aceptar la corrección")
async def accept(
    return_id: UUID, service: ServiceDep, session: SessionDep, principal: Auxiliar
) -> dict[str, str]:
    return await _action(session, service.accept(return_id, principal.user.id))


@returns_router.post("/{return_id}/close", summary="Cerrar una devolución aceptada")
async def close(
    return_id: UUID, service: ServiceDep, session: SessionDep, principal: Auxiliar
) -> dict[str, str]:
    return await _action(session, service.close(return_id, principal.user.id))


@returns_router.post("/{return_id}/new-return", summary="Registrar una nueva devolución")
async def new_return(
    return_id: UUID,
    body: NewReturnIn,
    service: ServiceDep,
    session: SessionDep,
    principal: Auxiliar,
) -> dict[str, str]:
    return await _action(
        session,
        service.new_return(return_id, body.observacion, body.motivos, principal.user.id),
    )
