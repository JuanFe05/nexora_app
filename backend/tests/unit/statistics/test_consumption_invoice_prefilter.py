"""El prefiltro SQL de Consumo es un superconjunto de `fila_cumple` y no altera Facturas Detalladas."""

from nexora.statistics.infrastructure.detailed_invoices_source import (
    SqlServerConsumptionInvoicesSource,
    SqlServerDetailedInvoicesSource,
)
from nexora.statistics.infrastructure.queries.detailed_invoices import (
    CONSUMPTION_INVOICES_EXPORT_SQL,
    CONSUMPTION_INVOICES_SQL,
    DETAILED_INVOICES_EXPORT_SQL,
    DETAILED_INVOICES_SQL,
)


def test_detailed_invoices_sql_is_unchanged_by_the_consumption_variant() -> None:
    assert "CERRADO" not in DETAILED_INVOICES_SQL
    assert "doc.tpo <> 'F'" not in DETAILED_INVOICES_EXPORT_SQL


def test_consumption_variant_filters_before_the_order_by_and_keeps_paging_rules() -> None:
    for sql in (CONSUMPTION_INVOICES_SQL, CONSUMPTION_INVOICES_EXPORT_SQL):
        where, order = sql.split("ORDER BY doc.fcha_dcto")
        assert "doc.tpo <> 'F'" in where
        assert "LIKE '%CERRADO%'" in where
        assert "LIKE '%URGENCIAS%'" in where
        assert "LIKE '%PARTICULAR%'" in where
        assert order.startswith(", doc.prfjo_dcto")
    assert "OFFSET :offset ROWS" in CONSUMPTION_INVOICES_SQL
    assert "OFFSET" not in CONSUMPTION_INVOICES_EXPORT_SQL
    assert "total_registros" not in CONSUMPTION_INVOICES_EXPORT_SQL


def test_consumption_source_uses_its_own_queries() -> None:
    class Reader: ...

    consumption = SqlServerConsumptionInvoicesSource(Reader())  # type: ignore[arg-type]
    detailed = SqlServerDetailedInvoicesSource(Reader())  # type: ignore[arg-type]
    assert consumption._export_query.sql == CONSUMPTION_INVOICES_EXPORT_SQL
    assert detailed._export_query.sql == DETAILED_INVOICES_EXPORT_SQL
