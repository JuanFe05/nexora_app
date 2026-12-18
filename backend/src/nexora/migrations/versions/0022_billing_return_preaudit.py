"""Pre-audit review status of returns, independent from the management status."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

revision = "0022_billing_return_preaudit"
down_revision = "0021_billing_return_doc_sequence"
branch_labels = None
depends_on = None

_TS = sa.DateTime(timezone=True)


def upgrade() -> None:
    # Existing returns were created before the pre-audit existed: they are already approved.
    op.add_column(
        "devoluciones",
        sa.Column("estado_revision", sa.String(20), nullable=False, server_default="APROBADA"),
        schema="billing",
    )
    op.add_column("devoluciones", sa.Column("id_usuario_decide", UUID(as_uuid=True)), schema="billing")
    op.add_column("devoluciones", sa.Column("fecha_decision", _TS), schema="billing")
    op.add_column("devoluciones", sa.Column("observacion_decision", sa.Text()), schema="billing")
    # Backfill: legacy rows are approved by the system at creation time.
    op.execute(
        "UPDATE billing.devoluciones SET fecha_decision = COALESCE(fecha_creacion, now()), "
        "id_usuario_decide = id_usuario_crea"
    )
    op.create_check_constraint(
        op.f("ck_devoluciones_estado_revision"),
        "devoluciones",
        "estado_revision IN ('PENDIENTE_REVISION','APROBADA','NO_PROCEDE','CANCELADA')",
        schema="billing",
    )
    op.create_check_constraint(
        op.f("ck_devoluciones_decision_coherente"),
        "devoluciones",
        "(estado_revision = 'PENDIENTE_REVISION') = (fecha_decision IS NULL)",
        schema="billing",
    )
    op.create_index(
        "ix_devoluciones_estado_revision", "devoluciones", ["estado_revision"], schema="billing"
    )


def downgrade() -> None:
    op.drop_index("ix_devoluciones_estado_revision", table_name="devoluciones", schema="billing")
    op.drop_constraint("ck_devoluciones_decision_coherente", "devoluciones", schema="billing")
    op.drop_constraint("ck_devoluciones_estado_revision", "devoluciones", schema="billing")
    for column in ("observacion_decision", "fecha_decision", "id_usuario_decide", "estado_revision"):
        op.drop_column("devoluciones", column, schema="billing")
