"""Narrow SQL equivalence by construction and public report equivalence."""

import asyncio

import pytest
from tests.unit.statistics.test_general_consumption import FILTER, admission, invoice
from tests.unit.statistics.test_lab_consumption import Source

from nexora.statistics.application.lab_consumption import LabConsumptionReport
from nexora.statistics.infrastructure.lab_consumption_source import (
    LabConsumptionAdmissionsSource,
    LabConsumptionInvoicesSource,
)
from nexora.statistics.infrastructure.queries.admissions import ADMISSIONS_EXPORT_SQL
from nexora.statistics.infrastructure.queries.detailed_invoices import DETAILED_INVOICES_EXPORT_SQL
from nexora.statistics.infrastructure.queries.lab_consumption import (
    ADMISSION_KEYS,
    INVOICE_KEYS,
    LAB_ADMISSIONS_QUERY,
    LAB_INVOICES_QUERY,
    narrow_projection,
)


@pytest.mark.parametrize("original,query,keys", [
    (ADMISSIONS_EXPORT_SQL, LAB_ADMISSIONS_QUERY, ADMISSION_KEYS),
    (DETAILED_INVOICES_EXPORT_SQL, LAB_INVOICES_QUERY, INVOICE_KEYS),
])
def test_only_projection_changes(original, query, keys) -> None:
    start = original.rindex("\nSELECT\n")
    end = original.index("\nFROM ", start)
    assert query.sql[:start] == original[:start]
    assert query.sql[query.sql.index("\nFROM ", start):] == original[end:]
    assert query.sql == narrow_projection(original, keys)
    assert query.list_params == frozenset({"sedes", "empresas", "lineas"})
    with pytest.raises(RuntimeError):
        narrow_projection(original, keys | {"missing_alias"})


async def test_narrow_sources_keep_exact_report_output() -> None:
    invoices = [invoice(lna_prdcto="LABORATORIO"), invoice(estado="ABIERTO"),
                invoice(pnto_atncn="URGENCIAS", emprs="PARTICULAR", lna_prdcto="LABORATORIO")]
    admissions = [admission(lna_prdcto="LABORATORIO"), admission(lna_prdcto="CONSULTA")]

    class Reader:
        async def fetch_all(self, query, params=None):
            return [{"id": 7, "nombre": "LABORATORIO"}]

        async def stream(self, query, params):
            assert params["lineas"] == [7]
            rows, keys = ((invoices, INVOICE_KEYS) if query == LAB_INVOICES_QUERY
                          else (admissions, ADMISSION_KEYS))
            yield [{key: row.get(key) for key in keys} for row in rows]

    old = LabConsumptionReport(Source(invoices), Source(admissions))
    reader = Reader()
    new = LabConsumptionReport(LabConsumptionInvoicesSource(reader),
                               LabConsumptionAdmissionsSource(reader))
    try:
        assert await new.build(FILTER) == await old.build(FILTER)
    finally:
        await old.aclose()
        await new.aclose()


async def test_lab_single_flight_ttl_and_capacity() -> None:
    source = Source([invoice(lna_prdcto="LABORATORIO")])
    report = LabConsumptionReport(source, Source([]), ttl_seconds=0.05, max_entries=1)
    try:
        first, second = await asyncio.gather(report.build(FILTER), report.build(FILTER))
        assert first == second
        assert len(source.calls) == 1
        await asyncio.sleep(0.07)
        assert await report.build(FILTER) == first
        assert len(source.calls) == 2
    finally:
        await report.aclose()
