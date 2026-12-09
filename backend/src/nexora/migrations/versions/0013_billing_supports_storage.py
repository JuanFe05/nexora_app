"""Soportes de facturacion, historial de envios y configuracion de almacenamiento.

- `soportes_admisiones` / `soportes_transacciones`: metadatos de cada PDF almacenado en el NAS.
  Guardan la ruta RELATIVA a la raiz de almacenamiento, por lo que cambiar la raiz no los toca.
- `historial_envios_soportes`: auditoria de envios, reemplazos y eliminaciones.
- `configuracion_almacenamiento` (+ auditoria): ruta raiz del NAS administrada por el backend.

Revision ID: 0013_billing_supports_storage
Revises: 0012_billing_status_catalogs
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0013_billing_supports_storage"
down_revision: str | None = "0012_billing_status_catalogs"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SUPPORT_TYPES = "('HEV','PDX','CRC','TAP','OPF','LDP','HAM','OTROS')"
_TS = sa.DateTime(timezone=True)
_NOW = sa.text("now()")


def _audit() -> list[sa.Column]:
    return [
        sa.Column("fecha_creacion", _TS, server_default=_NOW, nullable=False),
        sa.Column("fecha_actualizacion", _TS, server_default=_NOW, nullable=False),
    ]


def _supports_table(table: str, record_column: str, parent: str) -> None:
    op.create_table(
        table,
        sa.Column("id_soporte", sa.UUID(), nullable=False),
        sa.Column(record_column, sa.UUID(), nullable=False),
        sa.Column("tipo_soporte", sa.String(length=10), nullable=False),
        sa.Column("consecutivo", sa.SmallInteger(), server_default="1", nullable=False),
        sa.Column("nombre_archivo", sa.String(length=255), nullable=False),
        sa.Column("nombre_original", sa.String(length=255), nullable=False),
        sa.Column("ruta_relativa", sa.Text(), nullable=False),
        sa.Column("tamano_bytes", sa.BigInteger(), nullable=False),
        sa.Column("hash_sha256", sa.String(length=64), nullable=False),
        sa.Column("id_usuario_envia", sa.UUID(), nullable=False),
        sa.Column("fecha_envio", _TS, nullable=False),
        *_audit(),
        sa.CheckConstraint(
            f"tipo_soporte IN {SUPPORT_TYPES}", name=op.f(f"ck_{table}_tipo_valido")
        ),
        sa.CheckConstraint("tamano_bytes > 0", name=op.f(f"ck_{table}_tamano_positivo")),
        sa.CheckConstraint("consecutivo >= 1", name=op.f(f"ck_{table}_consecutivo_positivo")),
        sa.ForeignKeyConstraint(
            [record_column],
            [f"billing.{parent}.{record_column}"],
            ondelete="RESTRICT",
            name=op.f(f"fk_{table}_{record_column}"),
        ),
        sa.PrimaryKeyConstraint("id_soporte", name=op.f(f"pk_{table}")),
        sa.UniqueConstraint(
            record_column, "tipo_soporte", "consecutivo", name=op.f(f"uq_{table}_registro_tipo")
        ),
        schema="billing",
    )
    op.create_index(op.f(f"ix_{table}_{record_column}"), table, [record_column], schema="billing")


def upgrade() -> None:
    _supports_table("soportes_admisiones", "id_admision", "admisiones")
    _supports_table("soportes_transacciones", "id_transaccion", "transacciones")
    op.create_table(
        "historial_envios_soportes",
        sa.Column("id_historial", sa.UUID(), nullable=False),
        sa.Column("tipo_registro", sa.String(length=15), nullable=False),
        sa.Column("id_registro", sa.UUID(), nullable=False),
        sa.Column("accion", sa.String(length=15), nullable=False),
        sa.Column("tipo_soporte", sa.String(length=10), nullable=False),
        sa.Column("nombre_archivo", sa.String(length=255), nullable=False),
        sa.Column("tamano_bytes", sa.BigInteger(), nullable=True),
        sa.Column("id_usuario", sa.UUID(), nullable=False),
        sa.Column("fecha", _TS, server_default=_NOW, nullable=False),
        sa.CheckConstraint(
            "tipo_registro IN ('ADMISION','TRANSACCION')",
            name=op.f("ck_historial_envios_soportes_tipo_registro"),
        ),
        sa.CheckConstraint(
            "accion IN ('ENVIO','REEMPLAZO','ELIMINACION')",
            name=op.f("ck_historial_envios_soportes_accion"),
        ),
        sa.PrimaryKeyConstraint("id_historial", name=op.f("pk_historial_envios_soportes")),
        schema="billing",
    )
    op.create_index(
        "ix_historial_envios_soportes_registro",
        "historial_envios_soportes",
        ["tipo_registro", "id_registro", "fecha"],
        schema="billing",
    )
    op.create_table(
        "configuracion_almacenamiento",
        sa.Column("id_configuracion", sa.UUID(), nullable=False),
        sa.Column("clave", sa.String(length=40), nullable=False),
        sa.Column("nombre", sa.String(length=120), nullable=False),
        sa.Column("ruta_raiz", sa.Text(), nullable=False),
        sa.Column("id_usuario_actualiza", sa.UUID(), nullable=True),
        *_audit(),
        sa.PrimaryKeyConstraint("id_configuracion", name=op.f("pk_configuracion_almacenamiento")),
        sa.UniqueConstraint("clave", name=op.f("uq_configuracion_almacenamiento_clave")),
        schema="billing",
    )
    op.create_table(
        "configuracion_almacenamiento_auditoria",
        sa.Column("id_auditoria", sa.UUID(), nullable=False),
        sa.Column("clave", sa.String(length=40), nullable=False),
        sa.Column("ruta_anterior", sa.Text(), nullable=True),
        sa.Column("ruta_nueva", sa.Text(), nullable=False),
        sa.Column("id_usuario", sa.UUID(), nullable=False),
        sa.Column("fecha", _TS, server_default=_NOW, nullable=False),
        sa.PrimaryKeyConstraint(
            "id_auditoria", name=op.f("pk_configuracion_almacenamiento_auditoria")
        ),
        schema="billing",
    )


def downgrade() -> None:
    op.drop_table("configuracion_almacenamiento_auditoria", schema="billing")
    op.drop_table("configuracion_almacenamiento", schema="billing")
    op.drop_index(
        "ix_historial_envios_soportes_registro",
        table_name="historial_envios_soportes",
        schema="billing",
    )
    op.drop_table("historial_envios_soportes", schema="billing")
    op.drop_table("soportes_transacciones", schema="billing")
    op.drop_table("soportes_admisiones", schema="billing")
