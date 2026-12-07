"""Use cases for the public read model of billing."""

from collections.abc import Mapping
from datetime import date
from uuid import UUID

from nexora.billing.application.ports import BillingReadRepository, Catalog, ReadPage


class BillingQueries:
    def __init__(self, repository: BillingReadRepository) -> None:
        self._repository = repository

    async def list_catalog(
        self,
        catalog: Catalog,
        *,
        limit: int,
        offset: int,
        q: str | None,
        date_from: date | None = None,
        date_to: date | None = None,
    ) -> ReadPage:
        searchable = {Catalog.ADMISSIONS, Catalog.TRANSACTIONS, Catalog.COMPANIES, Catalog.PATIENTS}
        search = q if catalog in searchable else None
        ranged = catalog in {Catalog.ADMISSIONS, Catalog.TRANSACTIONS}
        return await self._repository.list_catalog(
            catalog,
            limit=limit,
            offset=offset,
            q=search,
            date_from=date_from if ranged else None,
            date_to=date_to if ranged else None,
        )

    async def list_sync_runs(self, *, limit: int, offset: int) -> ReadPage:
        return await self._repository.list_sync_runs(limit=limit, offset=offset)

    async def get_sync_run(self, run_id: UUID) -> Mapping[str, object] | None:
        return await self._repository.get_sync_run(run_id)
