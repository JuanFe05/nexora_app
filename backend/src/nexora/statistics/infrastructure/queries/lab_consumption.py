"""Narrow lab projections of the original exports, preserving all joins and predicates.

Only SELECT expressions are removed. In particular LEFT JOINs are NOT pruned: even
unused joins may multiply rows. Python still applies invoice_matches/is_laboratory;
SQL collation is not assumed equivalent to Python's Unicode normalization.
"""

import re

from nexora.integration_management.application.ports import ReadOnlyQuery
from nexora.statistics.infrastructure.queries.admissions import ADMISSIONS_EXPORT_SQL
from nexora.statistics.infrastructure.queries.detailed_invoices import DETAILED_INVOICES_EXPORT_SQL

INVOICE_KEYS = frozenset({
    "cnsctvo_dcto", "cdgo_prcdmnto", "lna_prdcto", "procedimiento", "cntdd",
    "fcha_ingrso_pcnte", "fcha_dcto", "admision", "estado", "emprs",
    "dscrp_transcn", "sede", "pnto_atncn",
})
ADMISSION_KEYS = frozenset({
    "cnsctvo_admsn", "cdgo_prcdmnto", "lna_prdcto", "prcdmnto", "cntdd",
    "fcha_admsn", "fcha_slda_admsn", "estdo_admsn", "emprsa", "sede",
})


def narrow_projection(sql: str, keys: frozenset[str]) -> str:
    """Fail closed when the known final SELECT/aliases change upstream."""
    start = sql.rindex("\nSELECT\n") + len("\nSELECT\n")
    end = sql.index("\nFROM ", start)
    projection = re.sub(r"--[^\n]*", "", sql[start:end])
    parts = []
    depth = 0
    quoted = False
    beginning = 0
    for i, char in enumerate(projection):
        if char == "'":
            quoted = not quoted
        elif not quoted:
            if char == "(":
                depth += 1
            elif char == ")":
                depth -= 1
            elif char == "," and depth == 0:
                parts.append(projection[beginning:i].strip())
                beginning = i + 1
    parts.append(projection[beginning:].strip())
    selected = []
    found = set()
    for part in parts:
        alias = re.search(r"\bAS\s+(\w+)\s*$", part, re.IGNORECASE)
        if alias is None:
            raise RuntimeError("No se pudo derivar la proyección de laboratorio.")
        if alias[1] in keys:
            selected.append(part)
            found.add(alias[1])
    if found != keys:
        raise RuntimeError("No se pudo derivar la proyección de laboratorio.")
    return sql[:start] + "    " + ",\n    ".join(selected) + "\n" + sql[end:]


LAB_INVOICES_QUERY = ReadOnlyQuery(
    name="statistics.lab_consumption_invoices",
    sql=narrow_projection(DETAILED_INVOICES_EXPORT_SQL, INVOICE_KEYS),
    list_params=frozenset({"sedes", "empresas", "lineas"}),
)
LAB_ADMISSIONS_QUERY = ReadOnlyQuery(
    name="statistics.lab_consumption_admissions",
    sql=narrow_projection(ADMISSIONS_EXPORT_SQL, ADMISSION_KEYS),
    list_params=frozenset({"sedes", "empresas", "lineas"}),
)
