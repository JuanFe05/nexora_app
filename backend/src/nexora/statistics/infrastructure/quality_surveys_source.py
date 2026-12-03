"""Report-specific sources; shared parameter and catalog invariants are reused."""

from nexora.integration_management.application.ports import SqlServerReader
from nexora.statistics.infrastructure.queries.admissions import ADMISSIONS_QUERY
from nexora.statistics.infrastructure.queries.detailed_invoices import DETAILED_INVOICES_QUERY
from nexora.statistics.infrastructure.queries.quality_surveys import (
    QUALITY_SURVEYS_ADMISSIONS_QUERY,
    QUALITY_SURVEYS_INVOICES_QUERY,
)
from nexora.statistics.infrastructure.report_source import SqlServerReportSource


class SqlServerQualitySurveysInvoicesSource(SqlServerReportSource):
    def __init__(self, reader: SqlServerReader) -> None:
        super().__init__(reader, DETAILED_INVOICES_QUERY, QUALITY_SURVEYS_INVOICES_QUERY)


class SqlServerQualitySurveysAdmissionsSource(SqlServerReportSource):
    def __init__(self, reader: SqlServerReader) -> None:
        super().__init__(reader, ADMISSIONS_QUERY, QUALITY_SURVEYS_ADMISSIONS_QUERY)
