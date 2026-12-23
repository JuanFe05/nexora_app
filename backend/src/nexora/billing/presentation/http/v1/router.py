"""Local billing reads and manual synchronization requests."""

from collections.abc import AsyncGenerator, Mapping
from contextlib import aclosing
from datetime import date, time
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from fastapi.responses import StreamingResponse

from nexora.billing.application.ports import (
    OWN_CATALOG_CODE_LIMITS,
    OWN_CATALOG_NAME_LIMITS,
    OWN_CATALOGS,
    ActiveSyncRunError,
    Catalog,
    CatalogItemInUseError,
    CatalogItemNotFoundError,
    DuplicateCatalogItemError,
    OwnCatalogData,
    OwnCatalogRepository,
    ReadPage,
)
from nexora.billing.application.queries import BillingQueries
from nexora.billing.application.radicador_export import COLUMNS, labeled_chunks
from nexora.billing.application.sync_requests import (
    GetSyncSchedule,
    RequestManualSync,
    SyncSchedule,
)
from nexora.billing.infrastructure.repositories.own_catalog import SqlAlchemyOwnCatalogRepository
from nexora.billing.infrastructure.repositories.read import (
    SqlAlchemyBillingReadRepository,
    SqlAlchemySyncRequestRepository,
)
from nexora.billing.presentation.http.v1.schemas import (
    CatalogItem,
    ManualSyncRequest,
    OwnCatalogItem,
    OwnCatalogWrite,
    PageResponse,
    SyncRunDetail,
    SyncRunItem,
    SyncScheduleResponse,
)
from nexora.identity_access.application.dto.auth import AuthenticatedPrincipal
from nexora.identity_access.domain.exceptions.identity import PermissionDenied
from nexora.identity_access.presentation.http.v1.dependencies.auth import (
    ContainerDep,
    PrincipalDep,
    SessionDep,
    require_permission,
)
from nexora.shared_kernel.export import ExportColumn
from nexora.shared_kernel.export_writers import WRITERS

billing_router = APIRouter(prefix="/billing", tags=["facturacion"])
MANUAL_SYNC_ROUTE = "request_manual_billing_sync"


def get_billing_queries(session: SessionDep) -> BillingQueries:
    return BillingQueries(SqlAlchemyBillingReadRepository(session))


def get_manual_sync(session: SessionDep) -> RequestManualSync:
    return RequestManualSync(SqlAlchemySyncRequestRepository(session))


def get_sync_schedule_query(container: ContainerDep, session: SessionDep) -> GetSyncSchedule:
    settings = container.settings
    schedule = SyncSchedule(
        automatic_enabled=settings.sync_auto_enabled,
        scheduled_time=time(settings.sync_schedule_hour, settings.sync_schedule_minute),
        timezone=settings.sync_timezone,
        history_start_date=settings.sync_history_start_date,
        reconciliation_interval_hours=settings.sync_reconciliation_interval_hours,
        poll_interval_seconds=settings.sync_poll_interval_seconds,
    )
    return GetSyncSchedule(SqlAlchemyBillingReadRepository(session), schedule, container.clock.now)


def get_own_catalogs(session: SessionDep) -> OwnCatalogRepository:
    return SqlAlchemyOwnCatalogRepository(session)


OwnCatalogsDep = Annotated[OwnCatalogRepository, Depends(get_own_catalogs)]
QueriesDep = Annotated[BillingQueries, Depends(get_billing_queries)]
Limit = Annotated[int, Query(ge=1, le=200)]
Offset = Annotated[int, Query(ge=0)]
CatalogPath = Annotated[str, Path(description=", ".join(Catalog))]

#: Quien filtra Radicadores necesita leer estos dos catalogos de estados.
_RADICADOR_LOOKUPS = {Catalog.SOURCE_STATUSES, Catalog.MANAGEMENT_STATUSES}


def catalog_permission(catalog: Catalog | str, action: str) -> str:
    """`facturacion.catalogos.<slug con _>.<ver|gestionar>`: un permiso propio por catalogo."""
    return f"facturacion.catalogos.{str(catalog).replace('-', '_')}.{action}"


def _view_gate(catalog: CatalogPath, principal: PrincipalDep) -> None:
    """403 sin el permiso del catalogo; un slug desconocido lo resuelve el handler (404)."""
    try:
        selected = Catalog(catalog)
    except ValueError:
        return
    codes = [catalog_permission(selected, "ver")]
    if selected in _RADICADOR_LOOKUPS:
        codes += [catalog_permission(c, "ver") for c in (Catalog.ADMISSIONS, Catalog.TRANSACTIONS)]
    if not any(principal.has_permission(code) for code in codes):
        raise PermissionDenied(codes[0])


def _manage_gate(catalog: CatalogPath, principal: PrincipalDep) -> None:
    try:
        selected = Catalog(catalog)
    except ValueError:
        return
    if selected in OWN_CATALOGS and not principal.has_permission(
        catalog_permission(selected, "gestionar")
    ):
        raise PermissionDenied(catalog_permission(selected, "gestionar"))


@billing_router.get(
    "/catalogs/{catalog}",
    dependencies=[Depends(_view_gate)],
    response_model=PageResponse[CatalogItem],
    responses={404: {"description": "Catálogo de facturación no encontrado"}},
    summary="Consultar un catálogo de facturación",
)
async def list_catalog(
    catalog: CatalogPath,
    queries: QueriesDep,
    limit: Limit = 50,
    offset: Offset = 0,
    q: Annotated[
        str | None, Query(description="Búsqueda en admisiones, transacciones, empresas y pacientes")
    ] = None,
    fecha_inicial: Annotated[
        date | None, Query(description="Opcional en admisiones y transacciones (día en Bogotá)")
    ] = None,
    fecha_final: Annotated[
        date | None, Query(description="Opcional en admisiones y transacciones (inclusiva)")
    ] = None,
    numero: Annotated[
        str | None, Query(description="Número de admisión o transacción (coincidencia parcial)")
    ] = None,
    estado_origen: Annotated[
        list[UUID] | None, Query(description="Estados de origen (repetible); omitir = Todos")
    ] = None,
    estado_gestion: Annotated[
        list[UUID] | None, Query(description="Estados de gestión (repetible); omitir = Todos")
    ] = None,
) -> ReadPage:
    try:
        selected = Catalog(catalog)
    except ValueError:
        raise HTTPException(404, "Catálogo de facturación no encontrado") from None
    ranged = selected in {Catalog.ADMISSIONS, Catalog.TRANSACTIONS}
    if ranged and fecha_inicial and fecha_final and fecha_final < fecha_inicial:
        raise HTTPException(422, "La fecha final no puede ser anterior a la fecha inicial.")
    return await queries.list_catalog(
        selected,
        limit=limit,
        offset=offset,
        q=q,
        date_from=fecha_inicial,
        date_to=fecha_final,
        source_status_ids=estado_origen,
        management_status_ids=estado_gestion,
        numero=numero.strip() if numero else None,
    )


@billing_router.get(
    "/catalogs/{catalog}/export",
    dependencies=[Depends(_view_gate)],
    response_class=StreamingResponse,
    responses={404: {"description": "Catálogo no exportable"}},
    summary="Exportar Radicador Admisiones o Radicador Transacciones (CSV, Excel o TXT)",
)
async def export_catalog(
    catalog: CatalogPath,
    queries: QueriesDep,
    formato: Annotated[Literal["csv", "xlsx", "txt"], Query()],
    columnas: Annotated[
        list[str], Query(min_length=1, max_length=20, description="Repetibles como id:tipo")
    ],
    q: Annotated[str | None, Query(description="Misma búsqueda que la tabla")] = None,
    fecha_inicial: Annotated[date | None, Query(description="Inicio (opcional)")] = None,
    fecha_final: Annotated[date | None, Query(description="Fin (opcional, inclusivo)")] = None,
    numero: Annotated[str | None, Query(description="Mismo filtro que la tabla")] = None,
    estado_origen: Annotated[
        list[UUID] | None, Query(description="Mismo filtro que la tabla")
    ] = None,
    estado_gestion: Annotated[
        list[UUID] | None, Query(description="Mismo filtro que la tabla")
    ] = None,
) -> StreamingResponse:
    try:
        selected_catalog = Catalog(catalog)
    except ValueError:
        selected_catalog = None
    if selected_catalog not in COLUMNS:
        raise HTTPException(404, "Catálogo de facturación no exportable")
    if fecha_inicial and fecha_final and fecha_final < fecha_inicial:
        raise HTTPException(422, "La fecha final no puede ser anterior a la fecha inicial.")
    available = {key: (key, label, kind) for key, label, kind in COLUMNS[selected_catalog]}
    selected: dict[str, tuple[str, str, str]] = {}
    for raw in columnas:
        key, _, kind = raw.partition(":")
        if key not in available:
            raise HTTPException(422, f"Columna de exportación desconocida: {key}.")
        if kind not in {"text", "number", "date"}:
            raise HTTPException(422, "Columna de exportación inválida.")
        if key in selected:
            raise HTTPException(422, f"Columna duplicada: {key}.")
        selected[key] = available[key]
    columns = list(selected.values())
    writer, media_type, extension = WRITERS[formato]
    rows = queries.export_catalog(
        selected_catalog,
        q=q.strip() if q else None,
        date_from=fecha_inicial,
        date_to=fecha_final,
        source_status_ids=estado_origen,
        management_status_ids=estado_gestion,
        numero=numero.strip() if numero else None,
    )
    chunks = labeled_chunks(columns, rows)
    first = await anext(chunks, None)  # fail before headers when the database is unavailable

    async def labeled() -> AsyncGenerator[list]:
        if first is not None:
            yield list(first)
        async for chunk in chunks:
            yield list(chunk)

    export_columns = [
        ExportColumn(label, "text" if kind == "datetime" else kind) for _, label, kind in columns
    ]

    async def body() -> AsyncGenerator[bytes]:
        async with aclosing(labeled()) as stream:
            async for block in writer(export_columns, stream):
                yield block

    prefix = (
        "radicador-admisiones"
        if selected_catalog is Catalog.ADMISSIONS
        else "radicador-transacciones"
    )
    period = "_".join(str(day) for day in (fecha_inicial, fecha_final) if day)
    filename = f"{prefix}_{period}.{extension}" if period else f"{prefix}.{extension}"
    return StreamingResponse(
        body(),
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


def _own_catalog(catalog: str) -> Catalog:
    try:
        selected = Catalog(catalog)
    except ValueError:
        selected = None
    if selected not in OWN_CATALOGS:
        raise HTTPException(404, "Catálogo de facturación no editable o no encontrado")
    return selected


def _own_data(catalog: Catalog, body: OwnCatalogWrite) -> OwnCatalogData:
    code_limit = OWN_CATALOG_CODE_LIMITS[catalog]
    if len(body.codigo) > code_limit:
        raise HTTPException(422, f"El código no puede superar {code_limit} caracteres.")
    limit = OWN_CATALOG_NAME_LIMITS[catalog]
    if len(body.nombre) > limit:
        raise HTTPException(422, f"El nombre no puede superar {limit} caracteres.")
    return OwnCatalogData(body.codigo, body.nombre, body.descripcion, body.activo)


_DUPLICATE = "Ya existe un registro con ese código o nombre."
_IN_USE = "No se puede eliminar: el registro está en uso. Desactívelo en su lugar."
_MISSING = "Registro del catálogo no encontrado"


@billing_router.post(
    "/catalogs/{catalog}",
    dependencies=[Depends(_manage_gate)],
    status_code=201,
    response_model=OwnCatalogItem,
    responses={404: {"description": "Catálogo no editable"}, 409: {"description": _DUPLICATE}},
    summary="Crear un registro de un catálogo propio de facturación",
)
async def create_own_catalog_item(
    catalog: CatalogPath, body: OwnCatalogWrite, repository: OwnCatalogsDep
) -> Mapping[str, object]:
    selected = _own_catalog(catalog)
    try:
        return await repository.create(selected, _own_data(selected, body))
    except DuplicateCatalogItemError:
        raise HTTPException(409, _DUPLICATE) from None


@billing_router.put(
    "/catalogs/{catalog}/{item_id}",
    dependencies=[Depends(_manage_gate)],
    response_model=OwnCatalogItem,
    responses={404: {"description": _MISSING}, 409: {"description": _DUPLICATE}},
    summary="Actualizar un registro de un catálogo propio de facturación",
)
async def update_own_catalog_item(
    catalog: CatalogPath, item_id: UUID, body: OwnCatalogWrite, repository: OwnCatalogsDep
) -> Mapping[str, object]:
    selected = _own_catalog(catalog)
    try:
        return await repository.update(selected, item_id, _own_data(selected, body))
    except DuplicateCatalogItemError:
        raise HTTPException(409, _DUPLICATE) from None
    except CatalogItemNotFoundError:
        raise HTTPException(404, _MISSING) from None


@billing_router.delete(
    "/catalogs/{catalog}/{item_id}",
    dependencies=[Depends(_manage_gate)],
    status_code=204,
    responses={404: {"description": _MISSING}, 409: {"description": _IN_USE}},
    summary="Eliminar un registro de un catálogo propio de facturación",
)
async def delete_own_catalog_item(
    catalog: CatalogPath, item_id: UUID, repository: OwnCatalogsDep
) -> None:
    selected = _own_catalog(catalog)
    try:
        await repository.delete(selected, item_id)
    except CatalogItemNotFoundError:
        raise HTTPException(404, _MISSING) from None
    except CatalogItemInUseError:
        raise HTTPException(409, _IN_USE) from None


@billing_router.get(
    "/sync/runs",
    dependencies=[Depends(require_permission("facturacion.sincronizacion.ver"))],
    response_model=PageResponse[SyncRunItem],
    summary="Consultar el historial de sincronización",
)
async def list_sync_runs(queries: QueriesDep, limit: Limit = 50, offset: Offset = 0) -> ReadPage:
    return await queries.list_sync_runs(limit=limit, offset=offset)


@billing_router.get(
    "/sync/runs/{run_id}",
    dependencies=[Depends(require_permission("facturacion.sincronizacion.ver"))],
    response_model=SyncRunDetail,
    responses={404: {"description": "Ejecución de sincronización no encontrada"}},
    summary="Consultar el detalle de una sincronización",
)
async def get_sync_run(run_id: UUID, queries: QueriesDep) -> Mapping[str, object]:
    run = await queries.get_sync_run(run_id)
    if run is None:
        raise HTTPException(404, "Ejecución de sincronización no encontrada")
    return run


@billing_router.post(
    "/sync/runs",
    name=MANUAL_SYNC_ROUTE,
    status_code=202,
    response_model=SyncRunItem,
    responses={409: {"description": "Ya hay una sincronización en curso o pendiente"}},
    summary="Solicitar una sincronización manual",
)
async def request_manual_sync(
    body: ManualSyncRequest,
    requests: Annotated[RequestManualSync, Depends(get_manual_sync)],
    principal: Annotated[
        AuthenticatedPrincipal, Depends(require_permission("facturacion.sincronizacion.ejecutar"))
    ],
) -> Mapping[str, object]:
    try:
        return await requests.execute(
            body.alcance, body.fecha_inicial, body.fecha_final, principal.user.id
        )
    except ActiveSyncRunError:
        raise HTTPException(409, "Ya hay una sincronización en curso o pendiente") from None


@billing_router.get(
    "/sync/schedule",
    dependencies=[Depends(require_permission("facturacion.sincronizacion.ver"))],
    response_model=SyncScheduleResponse,
    summary="Consultar la programación y el estado del worker",
)
async def get_sync_schedule(
    schedule: Annotated[GetSyncSchedule, Depends(get_sync_schedule_query)],
) -> Mapping[str, object]:
    return await schedule.execute()
