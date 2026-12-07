"""Use cases for the public read model of billing."""

from nexora.billing.application.ports import BillingReadRepository, Catalog, ReadPage


class BillingQueries:
    def __init__(self, repository: BillingReadRepository) -> None:
        self._repository = repository

    async def list_catalog(
        self, catalog: Catalog, *, limit: int, offset: int, q: str | None
    ) -> ReadPage:
        search = q if catalog in {Catalog.COMPANIES, Catalog.PATIENTS} else None
        return await self._repository.list_catalog(catalog, limit=limit, offset=offset, q=search)

    async def list_sync_runs(self, *, limit: int, offset: int) -> ReadPage:
        return await self._repository.list_sync_runs(limit=limit, offset=offset)
