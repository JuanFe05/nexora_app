"""Processed snapshot equivalence and cache scheduling through public methods."""

import asyncio
import threading
from datetime import date

import pytest
from tests.unit.statistics.test_quality_surveys import (
    ADMISSION,
    EXPECTED_ADMISSION,
    EXPECTED_INVOICE,
    INVOICE,
)

from nexora.statistics.application.quality_surveys import QualitySurveysReport
from nexora.statistics.domain.filters import ReportFilter

FILTER = ReportFilter(date(2026, 1, 1), date(2026, 1, 31), (), ())
EXPECTED = [EXPECTED_INVOICE] * 2 + [EXPECTED_ADMISSION]


class Source:
    def __init__(self, rows):
        self.rows = rows
        self.calls = 0
        self.entered = asyncio.Event()
        self.second_entered = asyncio.Event()
        self.release = asyncio.Event()
        self.release.set()
        self.fail = False

    async def stream(self, filters):
        self.calls += 1
        self.entered.set()
        if self.calls == 2:
            self.second_entered.set()
        await self.release.wait()
        if self.fail:
            raise ValueError("source failed")
        yield self.rows


def sources():
    return Source([INVOICE, INVOICE, INVOICE | {"lna_prdcto": "\tMEDICAMENTO\n"}]), Source(
        [ADMISSION, ADMISSION | {"cdgo_prcdmnto": "890701 "}]
    )


@pytest.mark.asyncio
async def test_rows_and_stream_reuse_equivalent_snapshot():
    invoices, admissions = sources()
    report = QualitySurveysReport(invoices, admissions)
    try:
        assert await report.rows(FILTER) == EXPECTED
        chunks = await report.chunks(FILTER)
        assert [row async for chunk in chunks for row in chunk] == EXPECTED
        assert await report.rows(FILTER) == EXPECTED
        assert (invoices.calls, admissions.calls) == (1, 1)
    finally:
        await report.aclose()


@pytest.mark.asyncio
async def test_single_flight_and_independent_builds_are_bounded():
    invoices, admissions = sources()
    invoices.release.clear()
    report = QualitySurveysReport(invoices, admissions, max_builds=2)
    tasks = []
    try:
        tasks = [asyncio.create_task(report.rows(FILTER)) for _ in range(3)]
        await invoices.entered.wait()
        second = ReportFilter(date(2025, 1, 1), FILTER.fecha_final, (), ())
        third = ReportFilter(date(2024, 1, 1), FILTER.fecha_final, (), ())
        tasks += [asyncio.create_task(report.rows(second)), asyncio.create_task(report.rows(third))]
        await asyncio.wait_for(invoices.second_entered.wait(), timeout=5)
        assert invoices.calls == 2
        invoices.release.set()
        assert await asyncio.gather(*tasks) == [EXPECTED] * 5
        assert (invoices.calls, admissions.calls) == (3, 3)
    finally:
        invoices.release.set()
        await asyncio.gather(*tasks, return_exceptions=True)
        await report.aclose()


@pytest.mark.asyncio
async def test_expiry_lru_and_active_export_survive_eviction():
    invoices, admissions = sources()
    clock = [0.0]
    report = QualitySurveysReport(invoices, admissions, clock=lambda: clock[0])
    try:
        active = await report.chunks(FILTER)
        clock[0] = 59.0
        assert await report.rows(FILTER) == EXPECTED
        assert invoices.calls == 1
        clock[0] = 60.0
        assert await report.rows(FILTER) == EXPECTED
        assert invoices.calls == 2
        for year in (2025, 2024):
            await report.rows(ReportFilter(date(year, 1, 1), FILTER.fecha_final, (), ()))
        assert [row async for chunk in active for row in chunk] == EXPECTED
        assert await report.rows(FILTER) == EXPECTED
        assert invoices.calls == 5
    finally:
        await report.aclose()


@pytest.mark.asyncio
async def test_failure_is_not_cached_and_projection_runs_in_worker(monkeypatch):
    from nexora.statistics.application import quality_surveys

    invoices, admissions = sources()
    main_thread = threading.get_ident()
    original = quality_surveys.project
    observed = []

    def project(*args, **kwargs):
        observed.append(threading.get_ident())
        return original(*args, **kwargs)

    monkeypatch.setattr(quality_surveys, "project", project)
    report = QualitySurveysReport(invoices, admissions)
    try:
        admissions.fail = True
        with pytest.raises(ValueError, match="source failed"):
            await report.rows(FILTER)
        admissions.fail = False
        assert await report.rows(FILTER) == EXPECTED
        assert invoices.calls == 2
        assert observed and all(thread != main_thread for thread in observed)
    finally:
        await report.aclose()
