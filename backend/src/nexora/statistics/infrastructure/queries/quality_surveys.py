"""Narrow projections derived from the existing exports, preserving row multiplicity.

All CTEs, joins, original predicates and ordering remain intact. Python remains
in charge of strip/casefold and exact CUPS matching. The binary line predicate
only excludes four literal spellings (and SQL space padding), all of which the
Python predicate excludes. Mixed case and Unicode variants pass to Python.
"""

import re

from nexora.integration_management.application.ports import ReadOnlyQuery
from nexora.statistics.domain.quality_surveys import COLUMNS, NAME_PARTS
from nexora.statistics.infrastructure.queries.admissions import ADMISSIONS_EXPORT_SQL
from nexora.statistics.infrastructure.queries.detailed_invoices import DETAILED_INVOICES_EXPORT_SQL


def _narrow(sql: str, *, admission: bool) -> str:
    marker = "\nFROM tbAdmisiones adm" if admission else "\nFROM cte_doc_x doc"
    prefix, remaining = sql.rsplit("\nSELECT\n", 1)
    projection, relations = remaining.split(marker, 1)
    wanted = set(NAME_PARTS) | {
        alias if admission else key for key, _, alias in COLUMNS if key != "nombre_completo"
    }
    expressions: dict[str, str] = {}
    start = 0
    for match in re.finditer(r"\bAS (\w+)\s*(?:,|$)", projection):
        alias = match.group(1)
        if alias in expressions:
            raise RuntimeError("Alias duplicado en la consulta de Encuestas de Calidad")
        expressions[alias] = projection[start:match.end()].strip().rstrip(",").rstrip()
        start = match.end()
    if not wanted <= expressions.keys() or len(wanted) != 14:
        raise RuntimeError("No se pudo derivar la consulta de Encuestas de Calidad")
    selected = ",\n".join(expressions[alias] for alias in expressions if alias in wanted)
    body, order = (marker + relations).rsplit("\nORDER BY", 1)
    # BIN2 avoids accent/case-insensitive collation excluding non-equivalent strings.
    prefilter = (
        "\n  AND LTRIM(RTRIM(ISNULL(lp.dscrpcn, ''))) COLLATE Latin1_General_100_BIN2"
        " NOT IN (N'medicamento', N'MEDICAMENTO',"
        " N'material - insumo medico qx', N'MATERIAL - INSUMO MEDICO QX')"
    )
    if admission:
        # SQL equality may admit padded strings; Python still checks exact equality.
        prefilter += "\n  AND cx.cdgo_prcdmnto = N'890701'"
    return prefix + "\nSELECT\n" + selected + "\n" + body + prefilter + "\nORDER BY" + order


QUALITY_SURVEYS_INVOICES_QUERY = ReadOnlyQuery(
    name="statistics.quality_surveys_invoices",
    sql=_narrow(DETAILED_INVOICES_EXPORT_SQL, admission=False),
    list_params=frozenset({"sedes", "empresas", "lineas"}),
)
QUALITY_SURVEYS_ADMISSIONS_QUERY = ReadOnlyQuery(
    name="statistics.quality_surveys_admissions",
    sql=_narrow(ADMISSIONS_EXPORT_SQL, admission=True),
    list_params=frozenset({"sedes", "empresas", "lineas"}),
)
