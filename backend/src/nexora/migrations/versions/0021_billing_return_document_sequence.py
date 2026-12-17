"""Independent sequences for additional return documents."""

import sqlalchemy as sa
from alembic import op

revision = "0021_billing_return_doc_sequence"
down_revision = "0020_billing_drop_legacy_returns"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("devoluciones_documentos", sa.Column(
        "consecutivo", sa.SmallInteger(), nullable=False, server_default="1"
    ), schema="billing")
    op.create_check_constraint(op.f("ck_devoluciones_documentos_consecutivo"),
                               "devoluciones_documentos", "consecutivo BETWEEN 1 AND 3",
                               schema="billing")
    op.drop_constraint("uq_devoluciones_documentos_soporte", "devoluciones_documentos",
                       schema="billing", type_="unique")
    op.create_unique_constraint("uq_devoluciones_documentos_soporte", "devoluciones_documentos",
                                ["id_devolucion", "tipo_soporte", "id_soporte", "consecutivo"],
                                schema="billing")
    op.create_index("uq_devoluciones_documentos_faltante", "devoluciones_documentos",
                    ["id_devolucion", "tipo_soporte", "consecutivo"], unique=True,
                    schema="billing", postgresql_where=sa.text("id_soporte IS NULL"))


def downgrade() -> None:
    op.drop_index("uq_devoluciones_documentos_faltante", table_name="devoluciones_documentos",
                  schema="billing")
    op.drop_constraint("uq_devoluciones_documentos_soporte", "devoluciones_documentos",
                       schema="billing", type_="unique")
    op.create_unique_constraint("uq_devoluciones_documentos_soporte", "devoluciones_documentos",
                                ["id_devolucion", "tipo_soporte", "id_soporte"], schema="billing")
    op.drop_constraint(op.f("ck_devoluciones_documentos_consecutivo"), "devoluciones_documentos",
                       schema="billing", type_="check")
    op.drop_column("devoluciones_documentos", "consecutivo", schema="billing")
