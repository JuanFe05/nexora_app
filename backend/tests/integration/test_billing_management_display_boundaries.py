"""Boundary cases of the single SQL display rule (whitespace, case, precedence)."""

import pytest
from sqlalchemy import literal, select

from nexora.billing.infrastructure.repositories.management_display import display_code
from tests.integration.test_billing_api import admin, billing_db

__all__ = ["admin", "billing_db"]  # fixtures reused by pytest

#: Every character Python's str.strip() treats as whitespace.
WHITESPACE = "".join(chr(i) for i in range(0x110000) if chr(i).isspace())


@pytest.mark.parametrize(
    "transaction,stored,invoice,source,cycle,expected",
    [
        (False, "PENDIENTE", None, None, None, "PENDIENTE"),
        (False, "PENDIENTE", WHITESPACE, None, None, "PENDIENTE"),
        (True, "PENDIENTE", WHITESPACE, None, None, "PENDIENTE"),
        (False, "ANULADO", "F-1", None, None, "ANULADO"),
        (False, "ENTREGADO", "F-1", WHITESPACE + "cerrado" + WHITESPACE, None, "NO_FACTURABLE"),
        (True, "DEVUELTO", "F-1", "anulado", None, "ENTREGADO"),
        (True, "ENTREGADO", None, "\tanulado\n", None, "ANULADO"),
        (True, "DEVUELTO", None, "\u00a0CeRrAdO\u00a0", None, "PENDIENTE"),
        (True, "PENDIENTE", "F-1", "ANULADO", "REENVIADA", "PENDIENTE_REVISION"),
        (False, "ANULADO", "F-1", "CERRADO", "PENDIENTE_REVISION", "PENDIENTE_DEVOLUCION"),
    ],
)
async def test_display_boundaries(billing_db, transaction, stored, invoice, source, cycle, expected):
    result = await billing_db.scalar(select(display_code(
        literal(stored), literal(invoice), literal(source), literal(cycle), transaction)))
    assert result == expected
