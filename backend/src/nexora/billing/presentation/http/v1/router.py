"""The billing API exposes local catalog and synchronization history reads only."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query

from nexora.billing.application.ports import Catalog, ReadPage
from nexora.billing.application.queries import BillingQueries
from nexora.billing.infrastructure.repositories.read import SqlAlchemyBillingReadRepository
from nexora.billing.presentation.http.v1.schemas import CatalogItem, PageResponse, SyncRunItem
from nexora.identity_access.presentation.http.v1.dependencies.auth import (
    SessionDep,
    require_permission,
)

billing_router = APIRouter(prefix="/billing", tags=["facturacion"])


def get_billing_queries(session: SessionDep) -> BillingQueries:
    return BillingQueries(SqlAlchemyBillingReadRepository(session))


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
    q: Annotated[str | None, Query(description="Búsqueda en empresas y pacientes")] = None,
) -> ReadPage:
    try:
        selected = Catalog(catalog)
    except ValueError:
        raise HTTPException(404, "Catálogo de facturación no encontrado") from None
    return await queries.list_catalog(selected, limit=limit, offset=offset, q=q)


@billing_router.get(
    "/sync/runs",
    dependencies=[Depends(require_permission("facturacion.sincronizacion.ver"))],
    response_model=PageResponse[SyncRunItem],
    summary="Consultar el historial de sincronización",
)
async def list_sync_runs(queries: QueriesDep, limit: Limit = 50, offset: Offset = 0) -> ReadPage:
    return await queries.list_sync_runs(limit=limit, offset=offset)
