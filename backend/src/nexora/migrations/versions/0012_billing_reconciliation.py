"""Add billing hash reconciliation checkpoints and soft source deletion."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0012_billing_reconciliation"
down_revision: str | None = "0014_billing_storage_patterns"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "billing"
RUN = "ejecuciones_sincronizacion"
DETAIL = "ejecuciones_sincronizacion_detalle"


def upgrade() -> None:
    for table in ("admisiones", "transacciones"):
        op.add_column(
            table, sa.Column("eliminado_origen_en", sa.DateTime(timezone=True)), schema=SCHEMA
        )
    for table in (RUN, DETAIL):
        op.add_column(
            table,
            sa.Column("eliminados", sa.Integer(), nullable=False, server_default="0"),
            schema=SCHEMA,
        )
    for column in (
        sa.Column("modo", sa.String(20)),
        sa.Column("estrategia_deteccion", sa.String(30)),
        sa.Column("cambio_tracking_disponible", sa.Boolean()),
    ):
        op.add_column(RUN, column, schema=SCHEMA)
    op.create_table(
        "sincronizacion_checkpoint",
        sa.Column("entidad", sa.String(30), primary_key=True),
        sa.Column("ciclo_iniciado_en", sa.DateTime(timezone=True)),
        sa.Column("cursor_fecha", sa.Date()),
        sa.Column("cubierta_hasta", sa.Date()),
        sa.Column("ultima_reconciliacion_completa_en", sa.DateTime(timezone=True)),
        sa.Column("ultima_exitosa_en", sa.DateTime(timezone=True)),
        sa.Column("ejecucion_id", sa.UUID()),
        sa.Column(
            "fecha_actualizacion",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        schema=SCHEMA,
    )


def downgrade() -> None:
    op.drop_table("sincronizacion_checkpoint", schema=SCHEMA)
    for name in ("cambio_tracking_disponible", "estrategia_deteccion", "modo"):
        op.drop_column(RUN, name, schema=SCHEMA)
    for table in (DETAIL, RUN):
        op.drop_column(table, "eliminados", schema=SCHEMA)
    for table in ("transacciones", "admisiones"):
        op.drop_column(table, "eliminado_origen_en", schema=SCHEMA)
