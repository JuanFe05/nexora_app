"""Remove return decision metadata while retaining the review state.

Upgrade destroys the real decision user, date and note in these columns.
Downgrade restores the SCHEMA only: it cannot restore those real values. It
uses the creator and creation date for non-pending rows and leaves notes null.
Audit events in devoluciones_eventos retain action, actor, date and note.
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

revision = "0024_drop_return_decision"
down_revision = "0023_support_delivered_events"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_constraint(op.f("ck_devoluciones_decision_coherente"), "devoluciones",
                       schema="billing", type_="check")
    for column in ("observacion_decision", "fecha_decision", "id_usuario_decide"):
        op.drop_column("devoluciones", column, schema="billing")


def downgrade() -> None:
    op.add_column("devoluciones", sa.Column("id_usuario_decide", UUID(as_uuid=True)),
                  schema="billing")
    op.add_column("devoluciones", sa.Column("fecha_decision", sa.DateTime(timezone=True)),
                  schema="billing")
    op.add_column("devoluciones", sa.Column("observacion_decision", sa.Text()), schema="billing")
    op.execute(
        "UPDATE billing.devoluciones SET fecha_decision = COALESCE(fecha_creacion, now()), "
        "id_usuario_decide = id_usuario_crea WHERE estado_revision <> 'PENDIENTE_REVISION'"
    )
    op.create_check_constraint(
        op.f("ck_devoluciones_decision_coherente"), "devoluciones",
        "(estado_revision = 'PENDIENTE_REVISION') = (fecha_decision IS NULL)", schema="billing",
    )
