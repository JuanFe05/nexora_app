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
PREAUDIT = "facturacion.devoluciones.preauditar"
CREATE = "facturacion.devoluciones.crear"
MANAGE = "facturacion.devoluciones.gestionar"
CORRECT = "facturacion.devoluciones.corregir"
REASSIGN = "facturacion.devoluciones.reasignar"
TRACE = "facturacion.devoluciones.trazabilidad"
_AUXILIAR_VIEWS = {"creadas", "gestionadas"}
_ADVISOR_VIEWS = {"mias", "gestionadas"}
Anyone = Annotated[
    AuthenticatedPrincipal, Depends(require_any_permission(CREATE, CORRECT, PREAUDIT, MANAGE))
]
Auxiliar = Annotated[AuthenticatedPrincipal, Depends(require_permission(CREATE))]
Advisor = Annotated[AuthenticatedPrincipal, Depends(require_permission(CORRECT))]
Tracer = Annotated[AuthenticatedPrincipal, Depends(require_permission(TRACE))]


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


class ReviewEditIn(EditIn):
    id_asesor: None = Field(default=None, exclude=True)

    @model_validator(mode="after")
    def no_assignee(self):
        if "id_asesor" in self.model_fields_set:
            raise ValueError("No se permite reasignar durante la preauditoría.")
        return self


class DecisionIn(BaseModel):
    observacion: str = Field(max_length=2000)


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
    return not _has_auxiliar_views(principal)


def _is_supervisor(principal: AuthenticatedPrincipal) -> bool:
    """The administrator supervises every advisor's returns instead of only their own."""
    return "ADMINISTRADOR" in principal.roles


def _can_see_all(principal: AuthenticatedPrincipal) -> bool:
    return _is_supervisor(principal) or principal.has_permission(MANAGE)


def _has_auxiliar_views(principal: AuthenticatedPrincipal) -> bool:
    return (_can_see_all(principal) or principal.has_permission(CREATE)
            or principal.has_permission(PREAUDIT))


def _is_advisor_coordinator(principal: AuthenticatedPrincipal) -> bool:
    """An advisor who also reads the returns assigned to the AUX_ASESORES users."""
    return (_is_advisor(principal) and principal.has_permission(CORRECT)
            and "COOR_ASESORES" in principal.roles)


async def _advisor_scope(
    repository: ReturnRepository, principal: AuthenticatedPrincipal
) -> UUID | frozenset[UUID]:
    if _is_advisor_coordinator(principal):
        return await repository.advisor_team(principal.user.id)
    return principal.user.id


def _allowed_views(principal: AuthenticatedPrincipal) -> set[str]:
    if _has_auxiliar_views(principal) or _is_advisor_coordinator(principal):
        return _AUXILIAR_VIEWS | _ADVISOR_VIEWS
    return set(_ADVISOR_VIEWS) if principal.has_permission(CORRECT) else set()


async def get_read_service(
    service: ServiceDep, session: SessionDep, principal: Anyone
) -> ReturnService:
    if _is_advisor_coordinator(principal):
        service.read_team = await ReturnRepository(session).advisor_team(principal.user.id)
    return service


ReadServiceDep = Annotated[ReturnService, Depends(get_read_service)]


def _iso(value: Any) -> Any:
    return value.isoformat() if hasattr(value, "isoformat") else value


def _plain(data: Any) -> Any:
    if isinstance(data, dict):
        return {k: _plain(v) for k, v in data.items()}
    if isinstance(data, list):
        return [_plain(v) for v in data]
    return _iso(data)


def _hides_creator(principal: AuthenticatedPrincipal) -> bool:
    """Neither AUX_ASESORES nor the advisor coordinator learns who created a return."""
    return "AUX_ASESORES" in principal.roles or (
        "COOR_ASESORES" in principal.roles and _is_advisor_coordinator(principal))


def _can_trace(principal: AuthenticatedPrincipal) -> bool:
    """The coordinator role never sees the traceability, whatever permission it carries."""
    return principal.has_permission(TRACE) and not _is_advisor_coordinator(principal)


def _mask_creator(payload: dict[str, Any], principal: AuthenticatedPrincipal) -> dict[str, Any]:
    """Hide only creator identity, after ownership and action flags are computed."""
    if _hides_creator(principal):
        return {**payload, "creada_por": None, "creada_por_id": None, "id_creador": None}
    return payload


def _hide_trace(payload: dict[str, Any], principal: AuthenticatedPrincipal) -> dict[str, Any]:
    """Drop the process events unless the caller holds the traceability permission."""
    if _can_trace(principal):
        return payload
    return {**payload, "eventos": []}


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
    creada_por: Annotated[UUID | None, Query()] = None,
    created_by: Annotated[UUID | None, Query()] = None,
    empresa: Annotated[str | None, Query(max_length=200)] = None,
    desde: Annotated[date | None, Query()] = None,
    hasta: Annotated[date | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 10,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict[str, Any]:
    if vista not in VIEWS:
        raise HTTPException(422, "Vista no válida.")
    if vista not in _allowed_views(principal):
        raise HTTPException(403, "No tiene permiso para esta vista.")
    supervisor = _is_supervisor(principal)
    record_type = None
    if tipo:
        record_type = _kind(tipo).record_type
    repository = ReturnRepository(session)
    coordinator = _is_advisor_coordinator(principal)
    scope = None
    if _is_advisor(principal) and (coordinator or vista in _ADVISOR_VIEWS):
        # «Mis devoluciones» is personal, also for a coordinator.
        scope = (principal.user.id if vista == "mias"
                 else await _advisor_scope(repository, principal))
    items, total = await repository.list(
        ReturnFilters(
            view=vista,
            # A masked user must not be able to probe creators by filtering on their ids.
            created_by=(principal.user.id if vista == "mias" and _has_auxiliar_views(principal)
                        else None if _hides_creator(principal)
                        else creada_por or created_by),
            record_type=record_type,
            number=numero.strip() if numero else None,
            status=estado,
            assigned_to=(
                asesor if (vista in _AUXILIAR_VIEWS or supervisor or coordinator) else None
            ),
            only_assigned_to=scope,
            company=empresa,
            date_from=desde,
            date_to=hasta,
        ),
        limit=limit,
        offset=offset,
    )
    for item in items:
        item["es_propia"] = item["creada_por_id"] == principal.user.id
    return {"items": _plain([_mask_creator(item, principal) for item in items]),
            "total": total, "limit": limit, "offset": offset}


@returns_router.get("/counts", summary="Contadores de cada vista visible para el usuario")
async def counts(principal: Anyone, session: SessionDep) -> dict[str, int]:
    repository = ReturnRepository(session)
    scope = await _advisor_scope(repository, principal) if _is_advisor(principal) else None
    coordinator = _is_advisor_coordinator(principal)
    scopes = []
    for view in _allowed_views(principal):
        scopes.append(ReturnFilters(
            view=view,
            created_by=(principal.user.id if view == "mias"
                        and _has_auxiliar_views(principal) else None),
            only_assigned_to=(principal.user.id if view == "mias" and coordinator
                              else scope if coordinator or view in _ADVISOR_VIEWS else None),
        ))
    return await repository.counts(scopes)


@returns_router.get("/advisors", summary="Asesores responsables para filtrar")
async def advisors(principal: Anyone, session: SessionDep) -> list[dict[str, Any]]:
    repository = ReturnRepository(session)
    if _is_advisor_coordinator(principal):
        team = await repository.advisor_team(principal.user.id)
        return _plain(await repository.advisors(team))
    if not _has_auxiliar_views(principal):
        raise HTTPException(403, "No tiene permiso para esta consulta.")
    return _plain(await repository.advisors())


@returns_router.get("/assignable-advisors", summary="Asesores disponibles para reasignar")
async def assignable_advisors(
    session: SessionDep,
    _: Annotated[AuthenticatedPrincipal, Depends(require_permission(REASSIGN))],
) -> list[dict[str, Any]]:
    return _plain(await ReturnRepository(session).assignable_advisors(advisor_roles=True))


class AssigneeIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id_asesor: UUID


@returns_router.put("/{return_id}/assignee", summary="Reasignar el asesor (coordinador)")
async def reassign(
    return_id: UUID,
    body: AssigneeIn,
    service: ReadServiceDep,
    session: SessionDep,
    principal: Annotated[AuthenticatedPrincipal, Depends(require_permission(REASSIGN))],
) -> dict[str, bool]:
    if not _is_advisor_coordinator(principal):
        raise HTTPException(403, "No tiene permiso para reasignar devoluciones.")
    try:
        visible = await service.reassign(return_id, principal.user.id, body.id_asesor)
        await session.commit()
    except ReturnError as error:
        await session.rollback()
        raise _fail(error) from None
    # False once it leaves the coordinator's scope, so the client closes the detail.
    return {"visible": visible}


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
async def detail(return_id: UUID, service: ReadServiceDep, principal: Anyone) -> dict[str, Any]:
    try:
        result = await service.detail(
            return_id, principal.user.id, advisor=_is_advisor(principal)
        )
        result["es_propia"] = result["creada_por_id"] == principal.user.id
        result["bloqueada_para_creador"] = result["creada_por_id"] == principal.user.id
        result["puede_revisar"] = (
            principal.has_permission(PREAUDIT) and not result["bloqueada_para_creador"]
            and result["estado_revision"] == "PENDIENTE_REVISION"
        )
        result["puede_editar"] = (
            result["estado"] in ("PENDIENTE", "EN_GESTION") and principal.has_permission(CREATE)
            and result["estado_revision"] == "APROBADA" and not result["bloqueada_para_creador"]
        )
        result["puede_reasignar"] = principal.has_permission(REASSIGN) and (
            result["puede_editar"]
            or (_is_advisor_coordinator(principal)
                and result["estado"] in ("PENDIENTE", "EN_GESTION")
                and result["estado_revision"] == "APROBADA")
        )
        return _plain(_hide_trace(_mask_creator(result, principal), principal))
    except ReturnError as error:
        raise _fail(error) from None


@returns_router.get("/{return_id}/original-files/{support_id}", response_class=Response)
async def original_file(
    return_id: UUID, support_id: UUID, service: ReadServiceDep, principal: Anyone
) -> Response:
    from urllib.parse import quote

    try:
        content, name = await service.read_original_document(
            return_id, support_id, principal.user.id, advisor=_is_advisor(principal)
        )
    except ReturnError as error:
        raise _fail(error) from None
    return Response(content, media_type="application/pdf", headers={
        "Content-Disposition": f"inline; filename*=UTF-8''{quote(name, safe='')}"
    })


@returns_router.get("/{return_id}/folder-files/{name}", response_class=Response)
async def folder_file(
    return_id: UUID, name: str, service: ReadServiceDep, principal: Anyone
) -> Response:
    from urllib.parse import quote

    try:
        content = await service.read_folder_document(
            return_id, name, principal.user.id, advisor=_is_advisor(principal)
        )
    except ReturnError as error:
        raise _fail(error) from None
    return Response(content, media_type="application/pdf", headers={
        "Content-Disposition": f"inline; filename*=UTF-8''{quote(name, safe='')}"
    })


@returns_router.get("/{return_id}/history", summary="Todos los ciclos del registro")
async def history(return_id: UUID, service: ReadServiceDep, principal: Tracer) -> list[Any]:
    if not _can_trace(principal):
        raise HTTPException(403, "No tiene permiso para consultar la trazabilidad.")
    try:
        cycles = await service.history(
            return_id, principal.user.id, advisor=_is_advisor(principal)
        )
        return _plain([_mask_creator(cycle, principal) for cycle in cycles])
    except ReturnError as error:
        raise _fail(error) from None


@returns_router.get(
    "/{return_id}/files/{version_id}", response_class=Response, summary="Ver una versión"
)
async def download(
    return_id: UUID, version_id: UUID, service: ReadServiceDep, principal: Anyone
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
            raise HTTPException(413, "El archivo supera el tamaño máximo permitido de "
                                f"{service.max_bytes // (1024 * 1024)} MB.")
        content.extend(block)
    try:
        result = await call(bytes(content))
        await session.commit()
    except ReturnError as error:
        await session.rollback()
        raise _fail(error) from None
    return _plain(result)


@returns_router.post("/{return_id}/start-management", summary="Iniciar la gestión de la devolución")
async def start_management(
    return_id: UUID, service: ServiceDep, session: SessionDep, principal: Advisor
) -> dict[str, str]:
    return await _action(session, service.start_management(return_id, principal.user.id))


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


@returns_router.patch("/{return_id}/review", summary="Editar la preauditoría")
async def preaudit_edit(
    return_id: UUID, body: ReviewEditIn, service: ServiceDep, session: SessionDep,
    principal: Annotated[AuthenticatedPrincipal, Depends(require_permission(
        "facturacion.devoluciones.editar"))],
):
    return await _action(session, service.preaudit_edit(return_id, principal.user.id,
        body.model_dump(exclude_unset=True)))


@returns_router.post("/{return_id}/approve", summary="Aprobar devolución")
async def approve(
    return_id: UUID, service: ServiceDep, session: SessionDep,
    principal: Annotated[AuthenticatedPrincipal, Depends(require_permission(
        "facturacion.devoluciones.aprobar"))],
):
    return await _action(session, service.approve(return_id, principal.user.id))


@returns_router.post("/{return_id}/cancel", summary="Cancelar devolución")
async def cancel(
    return_id: UUID, body: DecisionIn, service: ServiceDep, session: SessionDep,
    principal: Annotated[AuthenticatedPrincipal, Depends(require_permission(
        "facturacion.devoluciones.cancelar"))],
):
    return await _action(session, service.cancel(return_id, principal.user.id, body.observacion))
