"""T6 deterministic equivalence and concurrent filter checks."""

import asyncio

from tests.unit.statistics.test_general_consumption import FILTER, Fees, Source, invoice
from tests.unit.statistics.test_lab_consumption import Source as LabSource

from nexora.statistics.application.general_consumption import GeneralConsumptionReport
from nexora.statistics.application.lab_consumption import LabConsumptionReport
from nexora.statistics.domain.filters import ReportFilter


async def test_general_distinct_keys_do_not_block() -> None:
    entered = asyncio.Event()
    release = asyncio.Event()

    class Blocking(Source):
        async def stream(self, filters):
            if filters == FILTER:
                entered.set()
                await release.wait()
            async for chunk in super().stream(filters):
                yield chunk

    report = GeneralConsumptionReport(Blocking([]), Source([]), fees=Fees())
    first = asyncio.create_task(report.build(FILTER))
    await entered.wait()
    other = ReportFilter(FILTER.fecha_inicial, FILTER.fecha_final, (), ())
    second = asyncio.create_task(report.build(other))
    try:
        done, _ = await asyncio.wait([second], timeout=0.5)
        assert second in done
        assert second.result()["total_facturas"] == 0
    finally:
        release.set()
        await asyncio.gather(first, second)
        await report.aclose()


async def test_lab_repeated_build_equivalent_without_stream_requery() -> None:
    invoices = LabSource([invoice(lna_prdcto="LABORATORIO")])
    admissions = LabSource([])
    report = LabConsumptionReport(invoices, admissions)
    try:
        first = await report.build(FILTER)
        second = await report.build(FILTER)
        assert second == first
        assert first["total_facturas"] == 1
        assert len(invoices.calls) == len(admissions.calls) == 1
    finally:
        await report.aclose()


async def test_general_cached_output_equivalent() -> None:
    invoices = Source([invoice()])
    report = GeneralConsumptionReport(invoices, Source([]), fees=Fees())
    try:
        first = await report.build(FILTER)
        assert await report.build(FILTER) == first
        assert first["total_facturas"] == 1
        assert invoices.calls == [FILTER]
    finally:
        await report.aclose()
