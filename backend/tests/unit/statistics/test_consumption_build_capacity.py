"""Application-wide build capacity through public report operations."""

import asyncio
from collections.abc import AsyncIterator

import pytest
from tests.unit.statistics.test_general_consumption import FILTER, Fees, Source

from nexora.statistics.application.general_consumption import GeneralConsumptionReport
from nexora.statistics.application.lab_consumption import LabConsumptionReport
from nexora.statistics.application.management_secretariat import (
    InvoiceFilter,
    ManagementSecretariatReport,
)
from nexora.statistics.application.ports import CatalogOption
from nexora.statistics.domain.filters import ReportFilter


@pytest.mark.parametrize("kind", ["general", "lab", "secretariat"])
async def test_distinct_filters_have_bounded_build_capacity(kind: str) -> None:
    release = asyncio.Event()
    entered = asyncio.Event()
    active = peak = calls = 0
    streams_per_build = 1 if kind == "secretariat" else 2

    class HeldSource(Source):
        async def product_lines(self) -> list[CatalogOption]:
            return [CatalogOption(1, "LABORATORIO")]

        async def stream(self, filters: ReportFilter) -> AsyncIterator[list[dict]]:
            nonlocal active, peak, calls
            active += 1
            calls += 1
            peak = max(peak, active)
            if active >= 2 * streams_per_build:
                entered.set()
            try:
                await release.wait()
                yield []
            finally:
                active -= 1

    source = HeldSource([])
    if kind == "general":
        report = GeneralConsumptionReport(source, source, fees=Fees())
    elif kind == "lab":
        report = LabConsumptionReport(source, source)
    else:
        report = ManagementSecretariatReport(source)
    filters = [
        InvoiceFilter(FILTER.fecha_inicial, FILTER.fecha_final, (i,), ())
        for i in range(6)
    ]
    tasks = [
        asyncio.create_task(
            report.page(current, 1, 0) if kind == "secretariat" else report.build(current)
        )
        for current in filters
    ]
    try:
        await asyncio.wait_for(entered.wait(), 2)
        await asyncio.sleep(0.1)
        assert peak <= 2 * streams_per_build
    finally:
        release.set()
        results = await asyncio.gather(*tasks)
        close = getattr(report, "aclose", None)
        if close is not None:
            await close()
    assert active == 0 and calls == 6 * streams_per_build
    if kind == "secretariat":
        assert all(result.total == 0 and result.items == [] for result in results)
    else:
        assert all(result["total_facturas"] == result["total_admisiones"] == 0
                   for result in results)


@pytest.mark.parametrize("kind", ["general", "lab", "secretariat"])
@pytest.mark.parametrize("failure", ["error", "cancel"])
async def test_cache_hits_bypass_capacity_and_failed_builds_release_slots(
    kind: str, failure: str,
) -> None:
    release = asyncio.Event()
    entered = asyncio.Event()
    active = calls = 0
    fail = True
    streams_per_build = 1 if kind == "secretariat" else 2

    class HeldSource(Source):
        async def product_lines(self) -> list[CatalogOption]:
            return [CatalogOption(1, "LABORATORIO")]

        async def stream(self, filters: ReportFilter) -> AsyncIterator[list[dict]]:
            nonlocal active, calls
            calls += 1
            if filters.sedes != (0,) and fail:
                active += 1
                if active == 2 * streams_per_build:
                    entered.set()
                try:
                    await release.wait()
                    raise RuntimeError("synthetic failure")
                finally:
                    active -= 1
            yield []

    source = HeldSource([])
    if kind == "general":
        report = GeneralConsumptionReport(source, source, fees=Fees())
    elif kind == "lab":
        report = LabConsumptionReport(source, source)
    else:
        report = ManagementSecretariatReport(source)

    async def request(index: int):
        filters = InvoiceFilter(FILTER.fecha_inicial, FILTER.fecha_final, (index,), ())
        if kind == "secretariat":
            return await report.page(filters, 1, 0)
        return await report.build(filters)

    tasks = []
    try:
        cached = await request(0)
        tasks = [asyncio.create_task(request(i)) for i in (1, 2)]
        await asyncio.wait_for(entered.wait(), 2)
        before = calls
        assert await asyncio.wait_for(request(0), 1) == cached
        assert calls == before
        if failure == "cancel":
            for task in tasks:
                task.cancel()
        else:
            release.set()
        outcomes = await asyncio.gather(*tasks, return_exceptions=True)
        expected = asyncio.CancelledError if failure == "cancel" else RuntimeError
        assert all(isinstance(outcome, expected) for outcome in outcomes)
        assert active == 0
        fail = False
        # Both slots must be usable again, and failures must not have been cached.
        before = calls
        results = await asyncio.wait_for(
            asyncio.gather(request(1), request(2)), 2,
        )
        assert results == [cached, cached]
        assert calls == before + 2 * streams_per_build
    finally:
        release.set()
        await asyncio.gather(*tasks, return_exceptions=True)
        await report.aclose()
