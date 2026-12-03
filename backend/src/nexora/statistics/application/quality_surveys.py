"""Exact quality-survey projection with short-lived, disk-backed processed snapshots.

Two LRU entries, 60 seconds from build completion, two concurrent filter builds.
Legacy rows still returns the full response; exports read bounded snapshot chunks.
"""

import asyncio
import pickle
import tempfile
import threading
import time
import weakref
from collections import OrderedDict
from collections.abc import AsyncIterator, Callable
from concurrent.futures import ThreadPoolExecutor
from contextlib import aclosing
from typing import BinaryIO

from nexora.statistics.application.general_consumption import _thread
from nexora.statistics.application.ports import CatalogOption, ReportSource
from nexora.statistics.domain.filters import ReportFilter
from nexora.statistics.domain.quality_surveys import (
    ADMISSIONS_CUPS,
    EXCLUDED_PRODUCT_LINES,
    project,
)

# Final references may disappear during timer callbacks or after the loop closes.
# Finalization queues file closure in a worker, never disk IO in the event loop.
_CLOSER = ThreadPoolExecutor(max_workers=1, thread_name_prefix="quality-surveys-close")
_CHUNK_SIZE = 500


class _Part:
    def __init__(self) -> None:
        # Lifetime spans requests; finalization/close owns this anonymous file.
        self.file: BinaryIO = tempfile.TemporaryFile(mode="w+b")  # noqa: SIM115
        self.offsets: list[int] = []
        self.total = 0
        self.lock = threading.Lock()
        self.finalizer = weakref.finalize(self, _CLOSER.submit, self.file.close)

    def close(self) -> None:
        self.finalizer.detach()
        self.file.close()

    def append(self, raw_rows: list[dict], admission: bool) -> None:
        rows = []
        for raw in raw_rows:
            if str(raw.get("lna_prdcto") or "").strip().casefold() in EXCLUDED_PRODUCT_LINES:
                continue
            if admission and raw.get("cdgo_prcdmnto") != ADMISSIONS_CUPS:
                continue
            rows.append(project(raw, admission=admission))
            if len(rows) == _CHUNK_SIZE:
                self._write(rows)
                rows = []
        if rows:
            self._write(rows)

    def _write(self, rows: list[dict[str, str]]) -> None:
        self.offsets.append(self.file.tell())
        pickle.dump(rows, self.file, pickle.HIGHEST_PROTOCOL)
        self.total += len(rows)

    def read(self, index: int) -> list[dict[str, str]]:
        with self.lock:
            self.file.seek(self.offsets[index])
            return pickle.load(self.file)  # noqa: S301 -- own anonymous processed spool


type Snapshot = tuple[_Part, _Part]


class QualitySurveysReport:
    def __init__(
        self, invoices: ReportSource, admissions: ReportSource, *,
        max_builds: int = 2, clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._invoices = invoices
        self._admissions = admissions
        self._clock = clock
        self._builds = asyncio.Semaphore(max_builds)
        self._cache: OrderedDict[ReportFilter, tuple[Snapshot, float, asyncio.TimerHandle]] = (
            OrderedDict()
        )
        self._locks: dict[ReportFilter, tuple[asyncio.Lock, int]] = {}

    def _expire(self, filters: ReportFilter) -> None:
        if entry := self._cache.pop(filters, None):
            entry[2].cancel()

    async def _part(self, source: ReportSource, filters: ReportFilter, admission: bool) -> _Part:
        part = await _thread(_Part)
        try:
            async with aclosing(source.stream(filters)) as chunks:
                async for chunk in chunks:
                    await _thread(part.append, chunk, admission)
            return part
        except BaseException:
            await _thread(part.close)
            raise

    async def _build(self, filters: ReportFilter) -> Snapshot:
        tasks = (
            asyncio.create_task(self._part(self._invoices, filters, False)),
            asyncio.create_task(self._part(self._admissions, filters, True)),
        )
        try:
            invoices, admissions = await asyncio.gather(*tasks)
            return invoices, admissions
        except BaseException:
            for task in tasks:
                task.cancel()
            results = await asyncio.gather(*tasks, return_exceptions=True)
            for result in results:
                if isinstance(result, _Part):
                    await _thread(result.close)
            raise

    async def _snapshot(self, filters: ReportFilter) -> Snapshot:
        lock, users = self._locks.get(filters, (asyncio.Lock(), 0))
        self._locks[filters] = (lock, users + 1)
        try:
            async with lock:
                if cached := self._cache.get(filters):
                    if self._clock() < cached[1]:
                        self._cache.move_to_end(filters)
                        return cached[0]
                    self._expire(filters)
                async with self._builds:
                    snapshot = await self._build(filters)
                while len(self._cache) >= 2:
                    self._expire(next(iter(self._cache)))
                timer = asyncio.get_running_loop().call_later(60, self._expire, filters)
                self._cache[filters] = (snapshot, self._clock() + 60, timer)
                return snapshot
        finally:
            _, users = self._locks[filters]
            if users == 1:
                self._locks.pop(filters)
            else:
                self._locks[filters] = (lock, users - 1)

    async def sites(self) -> list[CatalogOption]:
        return await self._invoices.sites()

    async def companies(self) -> list[CatalogOption]:
        return await self._invoices.companies()

    async def chunks(self, filters: ReportFilter) -> AsyncIterator[list[dict[str, str]]]:
        """Build before returning the iterator, preserving errors before HTTP headers.

        The iterator pins both parts even if the cache expires or evicts the key.
        """
        snapshot = await self._snapshot(filters)

        async def read() -> AsyncIterator[list[dict[str, str]]]:
            for part in snapshot:
                for index in range(len(part.offsets)):
                    yield await _thread(part.read, index)

        return read()

    async def rows(self, filters: ReportFilter) -> list[dict[str, str]]:
        rows = []
        async with aclosing(await self.chunks(filters)) as chunks:
            async for chunk in chunks:
                rows.extend(chunk)
        return rows

    async def aclose(self) -> None:
        """Release cached snapshots; active iterators retain ownership of their files."""
        for filters in list(self._cache):
            self._expire(filters)
        await asyncio.wrap_future(_CLOSER.submit(lambda: None))
