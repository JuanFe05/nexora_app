"""Configurable folder patterns of the support storage (admissions / transactions)."""

import sqlalchemy as sa
from alembic import op

revision = "0014_billing_storage_patterns"
down_revision = "0013_billing_supports_storage"
branch_labels = None
depends_on = None

_TABLE = "configuracion_almacenamiento"
_COLUMNS = (
    ("carpeta_admisiones", 120, "Admisiones"),
    ("patron_admisiones", 300, "{EMPRESA}/Admisiones/{NUMERO_ADMISION}/"),
    ("carpeta_transacciones", 120, "Transacciones"),
    ("patron_transacciones", 300, "{EMPRESA}/Transacciones/{NUMERO_TRANSACCION}/"),
)


def upgrade() -> None:
    for name, length, default in _COLUMNS:
        op.add_column(
            _TABLE,
            sa.Column(name, sa.String(length=length), nullable=False, server_default=default),
            schema="billing",
        )


def downgrade() -> None:
    for name, _, _ in reversed(_COLUMNS):
        op.drop_column(_TABLE, name, schema="billing")
