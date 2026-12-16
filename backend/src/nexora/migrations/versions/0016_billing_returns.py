"""Documentary returns (Devoluciones): cycles, returned documents, file versions, history, notices.

- `devoluciones`: one review cycle per record (admission or transaction); a new cycle links to the
  previous one so the whole history is kept. Its status is independent of the record's statuses.
- `devoluciones_documentos`: each returned support with its own reason and observation.
- `devoluciones_versiones`: every stored file version (original and corrections); never deleted.
- `devoluciones_eventos`: chronological trail. `notificaciones`: internal notices per user.

Revision ID: 0016_billing_returns
Revises: 0015_billing_support_types
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0016_billing_returns"
down_revision: str | None = "0015_billing_support_types"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_TS = sa.DateTime(timezone=True)
_NOW = sa.text("now()")
_TICK = sa.text("clock_timestamp()")
STATUSES = "('PENDIENTE','EN_GESTION','REENVIADA','ACEPTADA','CERRADA')"
DOC_STATUSES = "('PENDIENTE','CORREGIDO','ACEPTADO','RECHAZADO')"
SUPPORT_TYPES = "('LDP','CRC','OPF','HEV','HUA','HAM','PDX','TAP','FAT','OTROS')"


def _audit() -> list[sa.Column]:
    return [
        sa.Column("fecha_creacion", _TS, server_default=_NOW, nullable=False),
        sa.Column("fecha_actualizacion", _TS, server_default=_NOW, nullable=False),
    ]


def upgrade() -> None:
    op.create_table(
        "devoluciones",
        sa.Column("id_devolucion", sa.UUID(), nullable=False),
        sa.Column("tipo_registro", sa.String(length=15), nullable=False),
        sa.Column("id_registro", sa.UUID(), nullable=False),
        sa.Column("ciclo", sa.SmallInteger(), server_default="1", nullable=False),
        sa.Column("id_devolucion_anterior", sa.UUID(), nullable=True),
        sa.Column("id_motivo_devolucion", sa.UUID(), nullable=True),
        sa.Column("motivo_general", sa.Text(), nullable=False),
        sa.Column("estado", sa.String(length=15), server_default="PENDIENTE", nullable=False),
        sa.Column("id_usuario_crea", sa.UUID(), nullable=False),
        sa.Column("id_usuario_asignado", sa.UUID(), nullable=False),
        sa.Column("fecha_reenvio", _TS, nullable=True),
        sa.Column("id_usuario_reenvia", sa.UUID(), nullable=True),
        sa.Column("fecha_revision", _TS, nullable=True),
        sa.Column("id_usuario_revisa", sa.UUID(), nullable=True),
        sa.Column("resultado_revision", sa.String(length=20), nullable=True),
        sa.Column("fecha_cierre", _TS, nullable=True),
        sa.Column("id_usuario_cierra", sa.UUID(), nullable=True),
        *_audit(),
        sa.CheckConstraint(
            "tipo_registro IN ('ADMISION','TRANSACCION')",
            name=op.f("ck_devoluciones_tipo_registro"),
        ),
        sa.CheckConstraint(f"estado IN {STATUSES}", name=op.f("ck_devoluciones_estado")),
        sa.CheckConstraint("ciclo >= 1", name=op.f("ck_devoluciones_ciclo")),
        sa.ForeignKeyConstraint(
            ["id_devolucion_anterior"],
            ["billing.devoluciones.id_devolucion"],
            ondelete="RESTRICT",
            name=op.f("fk_devoluciones_anterior"),
        ),
        sa.ForeignKeyConstraint(
            ["id_motivo_devolucion"],
            ["billing.motivos_devoluciones.id_motivo_devolucion"],
            ondelete="RESTRICT",
            name=op.f("fk_devoluciones_motivo"),
        ),
        sa.PrimaryKeyConstraint("id_devolucion", name=op.f("pk_devoluciones")),
        sa.UniqueConstraint(
            "tipo_registro", "id_registro", "ciclo", name=op.f("uq_devoluciones_registro_ciclo")
        ),
        schema="billing",
    )
    op.create_index(
        "ix_devoluciones_registro",
        "devoluciones",
        ["tipo_registro", "id_registro"],
        schema="billing",
    )
    op.create_index(
        "ix_devoluciones_asignado",
        "devoluciones",
        ["id_usuario_asignado", "estado"],
        schema="billing",
    )
    op.create_index(
        "ix_devoluciones_estado", "devoluciones", ["estado", "fecha_creacion"], schema="billing"
    )

    op.create_table(
        "devoluciones_documentos",
        sa.Column("id_devolucion_documento", sa.UUID(), nullable=False),
        sa.Column("id_devolucion", sa.UUID(), nullable=False),
        sa.Column("tipo_soporte", sa.String(length=10), nullable=False),
        sa.Column("id_soporte", sa.UUID(), nullable=True),
        sa.Column("faltante", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("id_motivo_devolucion", sa.UUID(), nullable=True),
        sa.Column("observacion", sa.Text(), nullable=False),
        sa.Column("estado", sa.String(length=10), server_default="PENDIENTE", nullable=False),
        *_audit(),
        sa.CheckConstraint(
            f"tipo_soporte IN {SUPPORT_TYPES}", name=op.f("ck_devoluciones_documentos_tipo")
        ),
        sa.CheckConstraint(
            f"estado IN {DOC_STATUSES}", name=op.f("ck_devoluciones_documentos_estado")
        ),
        sa.CheckConstraint(
            "faltante OR id_soporte IS NOT NULL", name=op.f("ck_devoluciones_documentos_origen")
        ),
        sa.ForeignKeyConstraint(
            ["id_devolucion"],
            ["billing.devoluciones.id_devolucion"],
            ondelete="RESTRICT",
            name=op.f("fk_devoluciones_documentos_devolucion"),
        ),
        sa.ForeignKeyConstraint(
            ["id_motivo_devolucion"],
            ["billing.motivos_devoluciones.id_motivo_devolucion"],
            ondelete="RESTRICT",
            name=op.f("fk_devoluciones_documentos_motivo"),
        ),
        sa.PrimaryKeyConstraint("id_devolucion_documento", name=op.f("pk_devoluciones_documentos")),
        sa.UniqueConstraint(
            "id_devolucion",
            "tipo_soporte",
            "id_soporte",
            name=op.f("uq_devoluciones_documentos_soporte"),
        ),
        schema="billing",
    )
    op.create_index(
        "ix_devoluciones_documentos_devolucion",
        "devoluciones_documentos",
        ["id_devolucion"],
        schema="billing",
    )

    op.create_table(
        "devoluciones_versiones",
        sa.Column("id_version", sa.UUID(), nullable=False),
        sa.Column("id_devolucion_documento", sa.UUID(), nullable=False),
        sa.Column("version", sa.SmallInteger(), nullable=False),
        sa.Column("origen", sa.String(length=10), nullable=False),
        sa.Column("nombre_archivo", sa.String(length=255), nullable=False),
        sa.Column("nombre_original", sa.String(length=255), nullable=False),
        sa.Column("ruta_relativa", sa.Text(), nullable=False),
        sa.Column("tamano_bytes", sa.BigInteger(), nullable=False),
        sa.Column("hash_sha256", sa.String(length=64), nullable=False),
        sa.Column("id_usuario", sa.UUID(), nullable=False),
        sa.Column("fecha", _TS, server_default=_NOW, nullable=False),
        sa.CheckConstraint(
            "origen IN ('ORIGINAL','CORRECCION')", name=op.f("ck_devoluciones_versiones_origen")
        ),
        sa.CheckConstraint("version >= 1", name=op.f("ck_devoluciones_versiones_version")),
        sa.ForeignKeyConstraint(
            ["id_devolucion_documento"],
            ["billing.devoluciones_documentos.id_devolucion_documento"],
            ondelete="RESTRICT",
            name=op.f("fk_devoluciones_versiones_documento"),
        ),
        sa.PrimaryKeyConstraint("id_version", name=op.f("pk_devoluciones_versiones")),
        sa.UniqueConstraint(
            "id_devolucion_documento", "version", name=op.f("uq_devoluciones_versiones_version")
        ),
        schema="billing",
    )

    op.create_table(
        "devoluciones_eventos",
        sa.Column("id_evento", sa.UUID(), nullable=False),
        sa.Column("id_devolucion", sa.UUID(), nullable=False),
        sa.Column("accion", sa.String(length=30), nullable=False),
        sa.Column("detalle", sa.Text(), nullable=True),
        sa.Column("id_usuario", sa.UUID(), nullable=False),
        sa.Column("fecha", _TS, server_default=_TICK, nullable=False),
        sa.ForeignKeyConstraint(
            ["id_devolucion"],
            ["billing.devoluciones.id_devolucion"],
            ondelete="RESTRICT",
            name=op.f("fk_devoluciones_eventos_devolucion"),
        ),
        sa.PrimaryKeyConstraint("id_evento", name=op.f("pk_devoluciones_eventos")),
        schema="billing",
    )
    op.create_index(
        "ix_devoluciones_eventos_devolucion",
        "devoluciones_eventos",
        ["id_devolucion", "fecha"],
        schema="billing",
    )

    op.create_table(
        "notificaciones",
        sa.Column("id_notificacion", sa.UUID(), nullable=False),
        sa.Column("id_usuario", sa.UUID(), nullable=False),
        sa.Column("tipo", sa.String(length=40), nullable=False),
        sa.Column("titulo", sa.String(length=200), nullable=False),
        sa.Column("mensaje", sa.Text(), nullable=False),
        sa.Column("ruta", sa.String(length=300), nullable=True),
        sa.Column("leida", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("fecha", _TS, server_default=_TICK, nullable=False),
        sa.PrimaryKeyConstraint("id_notificacion", name=op.f("pk_notificaciones")),
        schema="billing",
    )
    op.create_index(
        "ix_notificaciones_usuario",
        "notificaciones",
        ["id_usuario", "leida", "fecha"],
        schema="billing",
    )


def downgrade() -> None:
    for table in (
        "notificaciones",
        "devoluciones_eventos",
        "devoluciones_versiones",
        "devoluciones_documentos",
        "devoluciones",
    ):
        op.drop_table(table, schema="billing")
