"""Lab-only source wiring; reuse shared parameter and catalog invariants unchanged."""

from nexora.integration_management.application.ports import SqlServerReader
from nexora.statistics.infrastructure.queries.lab_consumption import (
    LAB_ADMISSIONS_QUERY,
    LAB_INVOICES_QUERY,
)
from nexora.statistics.infrastructure.report_source import SqlServerReportSource


class LabConsumptionInvoicesSource(SqlServerReportSource):
    def __init__(self, reader: SqlServerReader) -> None:
        super().__init__(reader, LAB_INVOICES_QUERY, LAB_INVOICES_QUERY)


class LabConsumptionAdmissionsSource(SqlServerReportSource):
    def __init__(self, reader: SqlServerReader) -> None:
        super().__init__(reader, LAB_ADMISSIONS_QUERY, LAB_ADMISSIONS_QUERY)
