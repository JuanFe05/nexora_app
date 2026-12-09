"""Motivos de devolucion: catalogo propio de NEXORA relacionado con las devoluciones.

Crea `billing.motivos_devoluciones`, la siembra con los motivos iniciales y agrega la FK
opcional `id_motivo_devolucion` a `devoluciones_admisiones` y `devoluciones_transacciones`.

Revision ID: 0011_billing_return_reasons
Revises: 0010_billing_sync_runs
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0011_billing_return_reasons"
down_revision: str | None = "0010_billing_sync_runs"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "billing"
TABLE = "motivos_devoluciones"
RETURN_TABLES = ("devoluciones_admisiones", "devoluciones_transacciones")

#: Copia congelada de los motivos iniciales (una migracion no importa codigo vivo).
REASONS = (
    "INCONSISTENCIA EN MEDICAMENTOS Y/O INSUMOS MEDICO QX",
    "SERVICIOS MAL LIQUIDADOS",
    "INCONSISTENCIA EN SOPORTES",
    "INCONSISTENCIA EN AUTORIZACIÓN",
    "INGRESO POR EMPRESA ERRADA",
    "INCONSISTENCIA EN COPAGOS Y/O CUOTAS MODERADORAS",
    "SERVICIOS NO COMENTADOS EN HC",
    "DOCUMENTOS SIN FIRMA DEL USUARIO",
    "INCONSISTENCIA EN NOMBRE Y/O IDENTIFICACIÓN DEL USUARIO",
    "FALTA NOTA DE ENFERMERIA",
    "INCONSISTENCIA EN NOTA DE ENFERMERIA",
    "SE SOLICITA RESULTADO A LABORATORIO",
)


def upgrade() -> None:
    op.create_table(
        TABLE,
        sa.Column("id_motivo_devolucion", sa.UUID(), nullable=False),
        sa.Column("codigo", sa.String(length=30), nullable=False),
        sa.Column("nombre", sa.String(length=200), nullable=False),
        sa.Column("descripcion", sa.Text(), nullable=True),
        sa.Column("estado", sa.Boolean(), server_default=sa.text("true"), nullable=False),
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
        sa.PrimaryKeyConstraint("id_motivo_devolucion", name=op.f(f"pk_{TABLE}")),
        sa.UniqueConstraint("codigo", name=op.f(f"uq_{TABLE}_codigo")),
        sa.UniqueConstraint("nombre", name=op.f(f"uq_{TABLE}_nombre")),
        schema=SCHEMA,
    )
    bind = op.get_bind()
    for number, name in enumerate(REASONS, start=1):
        bind.execute(
            sa.text(
                "INSERT INTO billing.motivos_devoluciones (id_motivo_devolucion, codigo, nombre) "
                "VALUES (gen_random_uuid(), :code, :name)"
            ),
            {"code": f"MOT_{number:02d}", "name": name},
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


def downgrade() -> None:
    for table in RETURN_TABLES:
        op.drop_index(op.f(f"ix_{table}_id_motivo_devolucion"), table_name=table, schema=SCHEMA)
        op.drop_constraint(
            op.f(f"fk_{table}_id_motivo_devolucion"),
            table,
            type_="foreignkey",
            schema=SCHEMA,
        )
        op.drop_column(table, "id_motivo_devolucion", schema=SCHEMA)
    op.drop_table(TABLE, schema=SCHEMA)
