"""Use cases for the public read model of billing."""

from collections.abc import AsyncIterator, Mapping, Sequence
from datetime import date
from uuid import UUID

from nexora.billing.application.ports import BillingReadRepository, Catalog, ReadPage
from nexora.billing.domain.management_status import MANAGEMENT_STATUSES

OPERATIONAL = {Catalog.ADMISSIONS, Catalog.TRANSACTIONS}
EXPORT_BLOCK = 1000


def presented_record(row: Mapping[str, object], catalog: Catalog) -> dict[str, object]:
    """Present SQL-projected display codes; do not recompute display rules."""
    data = dict(row)
    code = str(data.pop("estado_gestion_codigo"))
    data.pop("estado_devolucion", None)
    names = {str(code): name for _, code, name in MANAGEMENT_STATUSES}
    data["estado_gestion"] = names.get(code, data.get("estado_gestion"))
    return data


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
        source_status_ids: Sequence[UUID] | None = None,
        management_status_ids: Sequence[UUID] | None = None,
        numero: str | None = None,
    ) -> ReadPage:
        searchable = {Catalog.ADMISSIONS, Catalog.TRANSACTIONS, Catalog.COMPANIES, Catalog.PATIENTS}
        search = q if catalog in searchable else None
        ranged = catalog in {Catalog.ADMISSIONS, Catalog.TRANSACTIONS}
        page = await self._repository.list_catalog(
            catalog,
            limit=limit,
            offset=offset,
            q=search,
            date_from=date_from if ranged else None,
            date_to=date_to if ranged else None,
            source_status_ids=source_status_ids if ranged else None,
            management_status_ids=management_status_ids if ranged else None,
            numero=numero if ranged else None,
        )
        if catalog in OPERATIONAL:
            return ReadPage(
                [presented_record(row, catalog) for row in page.items], page.total, limit, offset
            )
        return page

    async def export_catalog(
        self,
        catalog: Catalog,
        *,
        q: str | None,
        date_from: date | None,
        date_to: date | None,
        source_status_ids: Sequence[UUID] | None = None,
        management_status_ids: Sequence[UUID] | None = None,
        numero: str | None = None,
    ) -> AsyncIterator[list[dict[str, object]]]:
        """Every row of the same query the table uses (same filters, order and display rules)."""
        if catalog not in OPERATIONAL:
            raise ValueError(f"Not an exportable catalog: {catalog}")
        offset = 0
        while True:
            page = await self.list_catalog(
                catalog,
                limit=EXPORT_BLOCK,
                offset=offset,
                q=q,
                date_from=date_from,
                date_to=date_to,
                source_status_ids=source_status_ids,
                management_status_ids=management_status_ids,
                numero=numero,
            )
            if not page.items:
                return
            yield [dict(row) for row in page.items]
            offset += len(page.items)
            if offset >= page.total:
                return

    async def list_sync_runs(self, *, limit: int, offset: int) -> ReadPage:
        return await self._repository.list_sync_runs(limit=limit, offset=offset)

    async def get_sync_run(self, run_id: UUID) -> Mapping[str, object] | None:
        return await self._repository.get_sync_run(run_id)
