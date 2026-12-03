"""Consulta y exportación de Facturas Detalladas después del ETL de Consumo General."""

import asyncio
import pickle
import tempfile
import threading
from collections import OrderedDict
from collections.abc import AsyncGenerator, AsyncIterator
from contextlib import aclosing
from dataclasses import dataclass, field
from typing import BinaryIO

from nexora.statistics.application.general_billing import Row
from nexora.statistics.application.general_consumption import _thread
from nexora.statistics.application.invoice_processing import process_invoice_chunks
from nexora.statistics.application.ports import CatalogOption, ReportPage, ReportSource
from nexora.statistics.domain.filters import ReportFilter
from nexora.statistics.domain.management_secretariat import InvoiceRow, project_invoice

_EXPORT_CHUNK_SIZE = 500
_SNAPSHOT_TTL = 60


@dataclass(frozen=True, slots=True)
class InvoiceFilter(ReportFilter):
    buscar: str = ""


@dataclass(slots=True)
class _Snapshot:
    file: BinaryIO
    offsets: list[int] = field(default_factory=list)
    total: int = 0
    lock: threading.Lock = field(default_factory=threading.Lock)

    def append(self, rows: list[InvoiceRow]) -> None:
        self.offsets.append(self.file.tell())
        pickle.dump(rows, self.file, pickle.HIGHEST_PROTOCOL)
        self.total += len(rows)

    def read(self, index: int) -> list[InvoiceRow]:
        with self.lock:
            self.file.seek(self.offsets[index])
            return pickle.load(self.file)  # noqa: S301 -- own anonymous temporary file


class ManagementSecretariatReport:
    """Two disk-backed snapshots, expired after 60 seconds; at most two active builds.

    Same-filter requests share one build; cached readers bypass the build capacity.

    SQL and invoice grouping remain unchanged. Active readers retain their snapshot
    after eviction; the anonymous file closes when its last reference is released.
    """

    def __init__(self, source: ReportSource) -> None:
        self._source = source
        self._cache: OrderedDict[InvoiceFilter, tuple[_Snapshot, asyncio.TimerHandle]] = (
            OrderedDict()
        )
        self._locks: dict[InvoiceFilter, tuple[asyncio.Lock, int]] = {}
        self._build_slots = asyncio.Semaphore(2)

    def _expire(self, filters: InvoiceFilter) -> None:
        if entry := self._cache.pop(filters, None):
            entry[1].cancel()

    async def _snapshot(self, filters: InvoiceFilter) -> _Snapshot:
        lock, users = self._locks.get(filters, (asyncio.Lock(), 0))
        self._locks[filters] = (lock, users + 1)
        try:
            async with lock:
                if cached := self._cache.get(filters):
                    self._cache.move_to_end(filters)
                    return cached[0]
                async with self._build_slots:
                    snapshot = _Snapshot(
                        await asyncio.to_thread(tempfile.TemporaryFile, mode="w+b")
                    )
                    raw = await asyncio.to_thread(tempfile.TemporaryFile, mode="w+b")
                    try:
                        # Preserve the reader's event loop; run disk IO and the unchanged ETL
                        # in a worker, like Consumo General, without materializing a period.
                        async with aclosing(self._source.stream(filters)) as chunks:
                            async for chunk in chunks:
                                await _thread(pickle.dump, chunk, raw, pickle.HIGHEST_PROTOCOL)
                        await _thread(self._process, raw, filters, snapshot)
                    except BaseException:
                        snapshot.file.close()
                        raise
                    finally:
                        raw.close()
                    while len(self._cache) >= 2:
                        self._expire(next(iter(self._cache)))
                    timer = asyncio.get_running_loop().call_later(
                        _SNAPSHOT_TTL, self._expire, filters
                    )
                    self._cache[filters] = (snapshot, timer)
                    return snapshot
        finally:
            _, users = self._locks[filters]
            if users == 1:
                self._locks.pop(filters)
            else:
                self._locks[filters] = (lock, users - 1)

    async def aclose(self) -> None:
        for lock, _ in list(self._locks.values()):
            async with lock:
                pass
        for filters in list(self._cache):
            self._expire(filters)

    async def sites(self) -> list[CatalogOption]:
        return await self._source.sites()

    async def companies(self) -> list[CatalogOption]:
        return await self._source.companies()

    async def product_lines(self) -> list[CatalogOption]:
        return await self._source.product_lines()

    def _process(self, raw: BinaryIO, filters: InvoiceFilter, snapshot: _Snapshot) -> None:
        raw.seek(0)

        async def chunks() -> AsyncGenerator[list[Row]]:
            while True:
                try:
                    yield pickle.load(raw)  # noqa: S301 -- own anonymous SQL spool
                except EOFError:
                    return

        async def process() -> None:
            chunk: list[InvoiceRow] = []
            async with aclosing(self._rows(filters, chunks())) as rows:
                async for row in rows:
                    chunk.append(row)
                    if len(chunk) == _EXPORT_CHUNK_SIZE:
                        snapshot.append(chunk)
                        chunk = []
                if chunk:
                    snapshot.append(chunk)

        asyncio.run(process())

    async def _rows(
        self, filters: InvoiceFilter, chunks: AsyncIterator[list[Row]]
    ) -> AsyncGenerator[InvoiceRow]:
        search = filters.buscar.casefold()
        async with aclosing(process_invoice_chunks(chunks)) as rows:
            async for row in rows:
                projected = project_invoice(row)
                if not search or any(
                    search in value.casefold() for value in projected.values() if value is not None
                ):
                    yield projected

    async def page(self, filters: InvoiceFilter, limit: int, offset: int) -> ReportPage:
        snapshot = await self._snapshot(filters)
        items: list[InvoiceRow] = []
        end = min(offset + limit, snapshot.total)
        for index in range(offset // _EXPORT_CHUNK_SIZE, (end + _EXPORT_CHUNK_SIZE - 1)
                           // _EXPORT_CHUNK_SIZE):
            chunk = await _thread(snapshot.read, index)
            start = index * _EXPORT_CHUNK_SIZE
            items.extend(chunk[max(0, offset - start):end - start])
        return ReportPage(items, snapshot.total)

    async def export_chunks(self, filters: InvoiceFilter) -> AsyncGenerator[list[InvoiceRow]]:
        snapshot = await self._snapshot(filters)
        for index in range(len(snapshot.offsets)):
            yield await _thread(snapshot.read, index)
