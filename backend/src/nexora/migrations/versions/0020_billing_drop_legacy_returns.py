"""Retira las tablas heredadas de devoluciones solo si estan vacias.

Downgrade recrea la estructura de 0009+0011 vacia; los datos no se restauran.
Los catalogos estados_devoluciones y motivos_devoluciones se conservan.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0020_billing_drop_legacy_returns"
down_revision: str | None = "0019_billing_realtime_events"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "billing"
TABLE = "motivos_devoluciones"
RETURN_TABLES = ("devoluciones_admisiones", "devoluciones_transacciones")


def upgrade() -> None:
    bind = op.get_bind()
    # Bloquear ambas antes de contar: impide inserciones concurrentes entre guardia y DROP.
    bind.execute(sa.text(
        "LOCK TABLE billing.devoluciones_admisiones, "
        "billing.devoluciones_transacciones IN ACCESS EXCLUSIVE MODE"
    ))
    populated = []
    for table in RETURN_TABLES:
        query = f"SELECT count(*) FROM billing.{table}"  # noqa: S608 - tablas constantes
        count = bind.execute(sa.text(query)).scalar_one()
        if count:
            populated.append(f"billing.{table}: {count} fila(s)")
    if populated:
        raise RuntimeError(
            "No se pueden eliminar las tablas de devoluciones heredadas con datos: "
            + "; ".join(populated)
        )
    for table in RETURN_TABLES:
        # DROP TABLE sin CASCADE: una dependencia inesperada debe abortar.
        op.drop_table(table, schema=SCHEMA)


def downgrade() -> None:
    op.create_table(
        "devoluciones_admisiones",
        sa.Column("id_devolucion", sa.UUID(), nullable=False),
        sa.Column("id_admision", sa.UUID(), nullable=False),
        sa.Column("id_estado_devolucion", sa.UUID(), nullable=False),
        sa.Column("numero_devolucion", sa.String(length=30), nullable=True),
        sa.Column("motivo", sa.Text(), nullable=False),
        sa.Column("id_usuario_devuelve", sa.UUID(), nullable=True),
        sa.Column("id_usuario_responsable", sa.UUID(), nullable=True),
        sa.Column("fecha_devolucion", sa.DateTime(timezone=True), nullable=False),
        sa.Column("fecha_correccion", sa.DateTime(timezone=True), nullable=True),
        sa.Column("fecha_reenvio", sa.DateTime(timezone=True), nullable=True),
        sa.Column("observacion_correccion", sa.Text(), nullable=True),
        sa.Column(
            "fecha_creacion",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "fecha_actualizacion",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["id_admision"],
            ["billing.admisiones.id_admision"],
            name=op.f("fk_devoluciones_admisiones_id_admision"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["id_estado_devolucion"],
            ["billing.estados_devoluciones.id_estado_devolucion"],
            name=op.f("fk_devoluciones_admisiones_id_estado_devolucion"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id_devolucion", name=op.f("pk_devoluciones_admisiones")),
        schema="billing",
    )
    op.create_index(
        op.f("ix_devoluciones_admisiones_id_admision"),
        "devoluciones_admisiones",
        ["id_admision"],
        unique=False,
        schema="billing",
    )
    op.create_index(
        op.f("ix_devoluciones_admisiones_id_estado_devolucion"),
        "devoluciones_admisiones",
        ["id_estado_devolucion"],
        unique=False,
        schema="billing",
    )
    op.create_table(
        "devoluciones_transacciones",
        sa.Column("id_devolucion", sa.UUID(), nullable=False),
        sa.Column("id_transaccion", sa.UUID(), nullable=False),
        sa.Column("id_estado_devolucion", sa.UUID(), nullable=False),
        sa.Column("numero_devolucion", sa.String(length=30), nullable=True),
        sa.Column("motivo", sa.Text(), nullable=False),
        sa.Column("id_usuario_devuelve", sa.UUID(), nullable=True),
        sa.Column("id_usuario_responsable", sa.UUID(), nullable=True),
        sa.Column("fecha_devolucion", sa.DateTime(timezone=True), nullable=False),
        sa.Column("fecha_correccion", sa.DateTime(timezone=True), nullable=True),
        sa.Column("fecha_reenvio", sa.DateTime(timezone=True), nullable=True),
        sa.Column("observacion_correccion", sa.Text(), nullable=True),
        sa.Column(
            "fecha_creacion",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "fecha_actualizacion",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["id_estado_devolucion"],
            ["billing.estados_devoluciones.id_estado_devolucion"],
            name=op.f("fk_devoluciones_transacciones_id_estado_devolucion"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["id_transaccion"],
            ["billing.transacciones.id_transaccion"],
            name=op.f("fk_devoluciones_transacciones_id_transaccion"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id_devolucion", name=op.f("pk_devoluciones_transacciones")),
        schema="billing",
    )
    op.create_index(
        op.f("ix_devoluciones_transacciones_id_estado_devolucion"),
        "devoluciones_transacciones",
        ["id_estado_devolucion"],
        unique=False,
        schema="billing",
    )
    op.create_index(
        op.f("ix_devoluciones_transacciones_id_transaccion"),
        "devoluciones_transacciones",
        ["id_transaccion"],
        unique=False,
        schema="billing",
    )
    for table in RETURN_TABLES:
        op.add_column(
            table,
            sa.Column("id_motivo_devolucion", sa.UUID(), nullable=True),
            schema=SCHEMA,
        )
        op.create_foreign_key(
            op.f(f"fk_{table}_id_motivo_devolucion"),
            table,
            TABLE,
            ["id_motivo_devolucion"],
            ["id_motivo_devolucion"],
            source_schema=SCHEMA,
            referent_schema=SCHEMA,
            ondelete="RESTRICT",
        )
        op.create_index(
            op.f(f"ix_{table}_id_motivo_devolucion"),
            table,
            ["id_motivo_devolucion"],
            schema=SCHEMA,
        )
