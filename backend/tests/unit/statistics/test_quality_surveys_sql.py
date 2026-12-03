"""Construction checks for report-local narrowing; no SQL Server required."""

import re

import pytest

from nexora.statistics.infrastructure.queries.admissions import ADMISSIONS_EXPORT_SQL
from nexora.statistics.infrastructure.queries.detailed_invoices import DETAILED_INVOICES_EXPORT_SQL


@pytest.mark.parametrize("admission", [False, True])
def test_narrow_query_preserves_relations_order_and_original_predicates(admission: bool) -> None:
    from nexora.statistics.infrastructure.queries.quality_surveys import (
        QUALITY_SURVEYS_ADMISSIONS_QUERY,
        QUALITY_SURVEYS_INVOICES_QUERY,
    )

    original = ADMISSIONS_EXPORT_SQL if admission else DETAILED_INVOICES_EXPORT_SQL
    query = QUALITY_SURVEYS_ADMISSIONS_QUERY if admission else QUALITY_SURVEYS_INVOICES_QUERY
    marker = "\nFROM tbAdmisiones adm" if admission else "\nFROM cte_doc_x doc"
    prefix, remaining = original.rsplit("\nSELECT\n", 1)
    projection, relations = remaining.split(marker, 1)
    assert query.sql.startswith(prefix + "\nSELECT\n")
    old_relations, order = (marker + relations).rsplit("\nORDER BY", 1)
    new_relations, new_order = query.sql.split(marker, 1)[1].rsplit("\nORDER BY", 1)
    assert (marker + new_relations).startswith(old_relations)
    assert new_order == order
    selected = query.sql[len(prefix + "\nSELECT\n"):].split(marker, 1)[0]
    aliases = re.findall(r"\bAS (\w+)\s*(?:,|$)", selected)
    assert len(aliases) == 14
    # Every selected expression is byte-identical to its original expression.
    expressions = re.split(r"(?<=,)\n", selected)
    assert all(
        expression.strip().rstrip(",") in projection
        for expression in expressions if expression.strip()
    )
    assert "Latin1_General_100_BIN2" in query.sql
    assert ("AND cx.cdgo_prcdmnto = N'890701'" in query.sql) == admission
    assert query.list_params == frozenset({"sedes", "empresas", "lineas"})
