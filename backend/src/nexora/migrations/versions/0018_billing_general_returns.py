"""General returns with multiple reasons; preserve historical documents and versions."""

import sqlalchemy as sa
from alembic import op

revision = "0018_billing_general_returns"
down_revision = "0017_iam_user_theme"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "devoluciones_motivos",
        sa.Column("id_devolucion_motivo", sa.UUID(), primary_key=True),
        sa.Column(
            "id_devolucion",
            sa.UUID(),
            sa.ForeignKey("billing.devoluciones.id_devolucion", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "id_motivo_devolucion",
            sa.UUID(),
            sa.ForeignKey("billing.motivos_devoluciones.id_motivo_devolucion", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("descripcion", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.UniqueConstraint("id_devolucion", "id_motivo_devolucion", name="devolucion_motivo"),
        schema="billing",
    )
    op.create_index(
        "ix_billing_devoluciones_motivos_id_devolucion",
        "devoluciones_motivos",
        ["id_devolucion"],
        schema="billing",
    )
    op.alter_column(
        "devoluciones_documentos",
        "observacion",
        existing_type=sa.Text(),
        nullable=True,
        schema="billing",
    )
    op.execute("""
        INSERT INTO billing.devoluciones_motivos
            (id_devolucion_motivo, id_devolucion, id_motivo_devolucion)
        SELECT gen_random_uuid(), id_devolucion, id_motivo_devolucion
        FROM (
            SELECT id_devolucion, id_motivo_devolucion FROM billing.devoluciones
            UNION
            SELECT id_devolucion, id_motivo_devolucion FROM billing.devoluciones_documentos
        ) reasons WHERE id_motivo_devolucion IS NOT NULL
        ON CONFLICT (id_devolucion, id_motivo_devolucion) DO NOTHING
    """)
    op.execute("""
        UPDATE billing.devoluciones r SET motivo_general = d.observaciones
        FROM (
            SELECT id_devolucion,
                   string_agg(tipo_soporte || ': ' || observacion, '; '
                              ORDER BY tipo_soporte, fecha_creacion,
                                       id_devolucion_documento) AS observaciones
            FROM billing.devoluciones_documentos GROUP BY id_devolucion
        ) d
        WHERE r.id_devolucion = d.id_devolucion
          AND btrim(coalesce(r.motivo_general, '')) = ''
          AND d.observaciones IS NOT NULL
    """)


def downgrade() -> None:
    op.execute(
        "UPDATE billing.devoluciones_documentos SET observacion = '' WHERE observacion IS NULL"
    )
    op.alter_column(
        "devoluciones_documentos",
        "observacion",
        existing_type=sa.Text(),
        nullable=False,
        schema="billing",
    )
    op.drop_table("devoluciones_motivos", schema="billing")
