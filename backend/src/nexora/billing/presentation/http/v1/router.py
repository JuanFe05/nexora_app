"""Local billing reads and manual synchronization requests."""

from collections.abc import Mapping
from datetime import date, time
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Path, Query

from nexora.billing.application.ports import ActiveSyncRunError, Catalog, ReadPage
from nexora.billing.application.queries import BillingQueries
from nexora.billing.application.sync_requests import (
    GetSyncSchedule,
    RequestManualSync,
    SyncSchedule,
)
from nexora.billing.infrastructure.repositories.read import (
    SqlAlchemyBillingReadRepository,
    SqlAlchemySyncRequestRepository,
)
from nexora.billing.presentation.http.v1.schemas import (
    CatalogItem,
    ManualSyncRequest,
    PageResponse,
    SyncRunDetail,
    SyncRunItem,
    SyncScheduleResponse,
)
from nexora.identity_access.application.dto.auth import AuthenticatedPrincipal
from nexora.identity_access.presentation.http.v1.dependencies.auth import (
    ContainerDep,
    SessionDep,
    require_permission,
)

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
        lookback_days=settings.sync_auto_lookback_days,
        poll_interval_seconds=settings.sync_poll_interval_seconds,
    )
    return GetSyncSchedule(SqlAlchemyBillingReadRepository(session), schedule, container.clock.now)


QueriesDep = Annotated[BillingQueries, Depends(get_billing_queries)]
Limit = Annotated[int, Query(ge=1, le=200)]
Offset = Annotated[int, Query(ge=0)]
CatalogPath = Annotated[str, Path(description=", ".join(Catalog))]


@billing_router.get(
    "/catalogs/{catalog}",
    dependencies=[Depends(require_permission("facturacion.catalogos.ver"))],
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
        date | None, Query(description="Obligatoria en admisiones y transacciones (día en Bogotá)")
    ] = None,
    fecha_final: Annotated[
        date | None, Query(description="Obligatoria en admisiones y transacciones (inclusiva)")
    ] = None,
) -> ReadPage:
    try:
        selected = Catalog(catalog)
    except ValueError:
        raise HTTPException(404, "Catálogo de facturación no encontrado") from None
    if selected in {Catalog.ADMISSIONS, Catalog.TRANSACTIONS}:
        if fecha_inicial is None or fecha_final is None:
            raise HTTPException(422, "Indique la fecha inicial y la fecha final de la consulta.")
        if fecha_final < fecha_inicial:
            raise HTTPException(422, "La fecha final no puede ser anterior a la fecha inicial.")
    return await queries.list_catalog(
        selected,
        limit=limit,
        offset=offset,
        q=q,
        date_from=fecha_inicial,
        date_to=fecha_final,
    )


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
