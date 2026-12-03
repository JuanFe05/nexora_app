"""Ensamblaje de la pestaña Facturas Detalladas de Secretaría Gerencia."""

from nexora.integration_management.application.ports import SqlServerReader
from nexora.statistics.application.management_secretariat import ManagementSecretariatReport
from nexora.statistics.infrastructure.detailed_invoices_source import (
    SqlServerConsumptionInvoicesSource,
)


def management_secretariat_invoices(reader: SqlServerReader) -> ManagementSecretariatReport:
    return ManagementSecretariatReport(SqlServerConsumptionInvoicesSource(reader))
