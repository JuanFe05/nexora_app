"""Use cases for the public read model of billing."""

from collections.abc import AsyncIterator, Mapping
from datetime import date
from uuid import UUID

from nexora.billing.application.ports import BillingReadRepository, Catalog, ReadPage
from nexora.billing.domain.management_status import (
    displayed_management_status,
    has_invoice,
    management_status_from_return,
)

OPERATIONAL = {Catalog.ADMISSIONS, Catalog.TRANSACTIONS}
EXPORT_BLOCK = 1000


def presented_record(row: Mapping[str, object], catalog: Catalog) -> dict[str, object]:
    """Invoice → Entregado display rule plus the latest return cycle priority (display only)."""
    data = dict(row)
    code = str(data.pop("estado_gestion_codigo"))
    cycle = data.pop("estado_devolucion", None)
    invoice = data.get("numero_factura")
    _, data["estado_gestion"] = displayed_management_status(
        code, invoice if isinstance(invoice, str) else None
    )
    source = data.get("estado_origen")
    normalized = source.strip().upper() if isinstance(source, str) else ""
    if catalog == Catalog.TRANSACTIONS and has_invoice(
        invoice if isinstance(invoice, str) else None
    ):
        data["estado_gestion"] = "Entregado"  # An invoice number always wins for transactions.
    elif catalog == Catalog.TRANSACTIONS and normalized in {"ANULADO", "CERRADO"}:
        # Without invoice, transactions mirror the source: ANULADO -> Anulado, CERRADO -> Pendiente.
        data["estado_gestion"] = "Anulado" if normalized == "ANULADO" else "Pendiente"
    elif normalized == "CERRADO":
        data["estado_gestion"] = "No facturable"
    from_return = management_status_from_return(cycle if isinstance(cycle, str) else None)
    if from_return is not None:  # The latest return cycle always has priority.
        data["estado_gestion"] = from_return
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
        source_status_id: UUID | None = None,
        management_status_id: UUID | None = None,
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
            source_status_id=source_status_id if ranged else None,
            management_status_id=management_status_id if ranged else None,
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
        date_from: date,
        date_to: date,
        source_status_id: UUID | None = None,
        management_status_id: UUID | None = None,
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
                source_status_id=source_status_id,
                management_status_id=management_status_id,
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
