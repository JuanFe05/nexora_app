"""Adds the HUA and FAT support types to the supports check constraints.

Revision ID: 0015_billing_support_types
Revises: 0012_billing_reconciliation
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0015_billing_support_types"
down_revision: str | None = "0012_billing_reconciliation"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_OLD = ("HEV", "PDX", "CRC", "TAP", "OPF", "LDP", "HAM", "OTROS")
_NEW = ("LDP", "CRC", "OPF", "HEV", "HUA", "HAM", "PDX", "TAP", "FAT", "OTROS")
_TABLES = ("soportes_admisiones", "soportes_transacciones")


def _swap(types: tuple[str, ...]) -> None:
    for table in _TABLES:
        name = op.f(f"ck_{table}_tipo_valido")
        op.drop_constraint(name, table, schema="billing", type_="check")
        op.create_check_constraint(
            name, table, sa.text(f"tipo_soporte IN {types}"), schema="billing"
        )


def upgrade() -> None:
    _swap(_NEW)


def downgrade() -> None:
    _swap(_OLD)
