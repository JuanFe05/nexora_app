"""Consulta y exportación de Facturas Detalladas después del ETL de Consumo General."""

from collections.abc import AsyncGenerator
from contextlib import aclosing
from dataclasses import dataclass

from nexora.statistics.application.invoice_processing import process_invoice_chunks
from nexora.statistics.application.ports import CatalogOption, ReportPage, ReportSource
from nexora.statistics.domain.filters import ReportFilter
from nexora.statistics.domain.management_secretariat import InvoiceRow, project_invoice

_EXPORT_CHUNK_SIZE = 500


@dataclass(frozen=True, slots=True)
class InvoiceFilter(ReportFilter):
    buscar: str = ""


class ManagementSecretariatReport:
    def __init__(self, source: ReportSource) -> None:
        self._source = source

    async def sites(self) -> list[CatalogOption]:
        return await self._source.sites()

    async def companies(self) -> list[CatalogOption]:
        return await self._source.companies()

    async def product_lines(self) -> list[CatalogOption]:
        return await self._source.product_lines()

    async def _rows(self, filters: InvoiceFilter) -> AsyncGenerator[InvoiceRow]:
        search = filters.buscar.casefold()
        async with aclosing(process_invoice_chunks(self._source.stream(filters))) as rows:
            async for row in rows:
                projected = project_invoice(row)
                if not search or any(
                    search in value.casefold() for value in projected.values() if value is not None
                ):
                    yield projected

    async def page(self, filters: InvoiceFilter, limit: int, offset: int) -> ReportPage:
        items = []
        total = 0
        async with aclosing(self._rows(filters)) as rows:
            async for row in rows:
                if offset <= total < offset + limit:
                    items.append(row)
                total += 1
        return ReportPage(items, total)

    async def export_chunks(self, filters: InvoiceFilter) -> AsyncGenerator[list[InvoiceRow]]:
        chunk: list[InvoiceRow] = []
        async with aclosing(self._rows(filters)) as rows:
            async for row in rows:
                chunk.append(row)
                if len(chunk) == _EXPORT_CHUNK_SIZE:
                    yield chunk
                    chunk = []
            if chunk:
                yield chunk
