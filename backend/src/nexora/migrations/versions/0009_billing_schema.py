"""Esquema `billing` (facturacion): catalogos, maestros, admisiones, transacciones y monitoreo.

Crea el modelo de datos del contexto y siembra `estados_gestion` (catalogo propio de NEXORA).
No toca tablas de otros contextos. Las `id_usuario_*` son UUID logicos sin FK a `iam`.

Revision ID: 0009_billing_schema
Revises: 0008_user_permission_overrides
Create Date: 2026-12-07
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0009_billing_schema"
down_revision: str | None = "0008_user_permission_overrides"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


#: Copia congelada del catalogo (id fijo, codigo, nombre): una migracion no importa codigo vivo.
MANAGEMENT_STATUSES = (
    ("0b6f1a10-0000-4000-8000-000000000001", "PENDIENTE", "Pendiente"),
    ("0b6f1a10-0000-4000-8000-000000000002", "ENTREGADO", "Entregado"),
    ("0b6f1a10-0000-4000-8000-000000000003", "NO_FACTURABLE", "No facturable"),
    ("0b6f1a10-0000-4000-8000-000000000004", "DEVUELTO", "Devuelto"),
    ("0b6f1a10-0000-4000-8000-000000000005", "ANULADO", "Anulado"),
)


def upgrade() -> None:
    op.execute("CREATE SCHEMA IF NOT EXISTS billing")
    op.create_table(
        "ejecuciones_sincronizacion",
        sa.Column("id_ejecucion", sa.UUID(), nullable=False),
        sa.Column("consulta", sa.String(length=30), nullable=False),
        sa.Column("fecha_inicio_ventana", sa.Date(), nullable=True),
        sa.Column("fecha_fin_ventana", sa.Date(), nullable=True),
        sa.Column("estado", sa.String(length=10), nullable=False),
        sa.Column(
            "iniciada_en",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("finalizada_en", sa.DateTime(timezone=True), nullable=True),
        sa.Column("leidos", sa.Integer(), server_default="0", nullable=False),
        sa.Column("insertados", sa.Integer(), server_default="0", nullable=False),
        sa.Column("actualizados", sa.Integer(), server_default="0", nullable=False),
        sa.Column("sin_cambios", sa.Integer(), server_default="0", nullable=False),
        sa.Column("con_error", sa.Integer(), server_default="0", nullable=False),
        sa.Column("mensaje_error", sa.Text(), nullable=True),
        sa.CheckConstraint(
            "consulta IN ('catalogos','empresas_pacientes','admisiones','transacciones')",
            name=op.f("ck_ejecuciones_sincronizacion_consulta_valida"),
        ),
        sa.CheckConstraint(
            "estado IN ('EN_CURSO','OK','PARCIAL','ERROR')",
            name=op.f("ck_ejecuciones_sincronizacion_estado_valido"),
        ),
        sa.PrimaryKeyConstraint("id_ejecucion", name=op.f("pk_ejecuciones_sincronizacion")),
        schema="billing",
    )
    op.create_index(
        "ix_ejecuciones_sincronizacion_consulta_iniciada",
        "ejecuciones_sincronizacion",
        ["consulta", "iniciada_en"],
        unique=False,
        schema="billing",
    )
    op.create_table(
        "estados_devoluciones",
        sa.Column("id_estado_devolucion", sa.UUID(), nullable=False),
        sa.Column("codigo", sa.String(length=30), nullable=False),
        sa.Column("nombre", sa.String(length=100), nullable=False),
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
        sa.PrimaryKeyConstraint("id_estado_devolucion", name=op.f("pk_estados_devoluciones")),
        sa.UniqueConstraint("codigo", name=op.f("uq_estados_devoluciones_codigo")),
        schema="billing",
    )
    op.create_table(
        "estados_gestion",
        sa.Column("id_estado_gestion", sa.UUID(), nullable=False),
        sa.Column("codigo", sa.String(length=20), nullable=False),
        sa.Column("nombre", sa.String(length=50), nullable=False),
        sa.Column("descripcion", sa.String(length=300), nullable=True),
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
        sa.CheckConstraint(
            "codigo IN ('PENDIENTE','ENTREGADO','NO_FACTURABLE','DEVUELTO','ANULADO')",
            name=op.f("ck_estados_gestion_codigo_valido"),
        ),
        sa.PrimaryKeyConstraint("id_estado_gestion", name=op.f("pk_estados_gestion")),
        sa.UniqueConstraint("codigo", name=op.f("uq_estados_gestion_codigo")),
        schema="billing",
    )
    op.create_table(
        "estados_origen",
        sa.Column("id_estado_origen", sa.UUID(), nullable=False),
        sa.Column("codigo_estado_origen", sa.String(length=10), nullable=False),
        sa.Column("id_origen", sa.BigInteger(), nullable=True),
        sa.Column("nombre", sa.String(length=200), nullable=False),
        sa.Column("fecha_sincronizacion", sa.DateTime(timezone=True), nullable=True),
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
        sa.PrimaryKeyConstraint("id_estado_origen", name=op.f("pk_estados_origen")),
        sa.UniqueConstraint(
            "codigo_estado_origen", name=op.f("uq_estados_origen_codigo_estado_origen")
        ),
        sa.UniqueConstraint("id_origen", name=op.f("uq_estados_origen_id_origen")),
        schema="billing",
    )
    op.create_table(
        "sexos",
        sa.Column("id_sexo", sa.UUID(), nullable=False),
        sa.Column("codigo_sexo", sa.String(length=10), nullable=False),
        sa.Column("id_origen", sa.BigInteger(), nullable=True),
        sa.Column("descripcion", sa.String(length=200), nullable=False),
        sa.Column("fecha_sincronizacion", sa.DateTime(timezone=True), nullable=True),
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
        sa.PrimaryKeyConstraint("id_sexo", name=op.f("pk_sexos")),
        sa.UniqueConstraint("codigo_sexo", name=op.f("uq_sexos_codigo_sexo")),
        sa.UniqueConstraint("id_origen", name=op.f("uq_sexos_id_origen")),
        schema="billing",
    )
    op.create_table(
        "tipos_documentos",
        sa.Column("id_tipo_documento", sa.UUID(), nullable=False),
        sa.Column("codigo_tipo_documento", sa.String(length=10), nullable=False),
        sa.Column("id_origen", sa.BigInteger(), nullable=True),
        sa.Column("descripcion", sa.String(length=200), nullable=False),
        sa.Column("fecha_sincronizacion", sa.DateTime(timezone=True), nullable=True),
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
        sa.PrimaryKeyConstraint("id_tipo_documento", name=op.f("pk_tipos_documentos")),
        sa.UniqueConstraint(
            "codigo_tipo_documento", name=op.f("uq_tipos_documentos_codigo_tipo_documento")
        ),
        sa.UniqueConstraint("id_origen", name=op.f("uq_tipos_documentos_id_origen")),
        schema="billing",
    )
    op.create_table(
        "tipos_empresas",
        sa.Column("id_tipo_empresa", sa.UUID(), nullable=False),
        sa.Column("id_origen", sa.BigInteger(), nullable=False),
        sa.Column("descripcion", sa.String(length=200), nullable=False),
        sa.Column("fecha_sincronizacion", sa.DateTime(timezone=True), nullable=True),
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
        sa.PrimaryKeyConstraint("id_tipo_empresa", name=op.f("pk_tipos_empresas")),
        sa.UniqueConstraint("id_origen", name=op.f("uq_tipos_empresas_id_origen")),
        schema="billing",
    )
    op.create_table(
        "empresas",
        sa.Column("id_empresa", sa.UUID(), nullable=False),
        sa.Column("id_origen", sa.BigInteger(), nullable=False),
        sa.Column("id_tipo_empresa", sa.UUID(), nullable=True),
        sa.Column("nit_empresa", sa.String(length=30), nullable=True),
        sa.Column("nombre_empresa", sa.String(length=300), nullable=False),
        sa.Column("fecha_actualizacion_origen", sa.DateTime(timezone=True), nullable=True),
        sa.Column("hash_origen", sa.String(length=64), nullable=True),
        sa.Column("fecha_sincronizacion", sa.DateTime(timezone=True), nullable=True),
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
            ["id_tipo_empresa"],
            ["billing.tipos_empresas.id_tipo_empresa"],
            name=op.f("fk_empresas_id_tipo_empresa"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id_empresa", name=op.f("pk_empresas")),
        sa.UniqueConstraint("id_origen", name=op.f("uq_empresas_id_origen")),
        schema="billing",
    )
    op.create_index(
        op.f("ix_empresas_id_tipo_empresa"),
        "empresas",
        ["id_tipo_empresa"],
        unique=False,
        schema="billing",
    )
    op.create_index(
        "ix_empresas_nit_empresa", "empresas", ["nit_empresa"], unique=False, schema="billing"
    )
    op.create_table(
        "pacientes",
        sa.Column("id_paciente", sa.UUID(), nullable=False),
        sa.Column("id_origen", sa.BigInteger(), nullable=True),
        sa.Column("id_tipo_documento", sa.UUID(), nullable=False),
        sa.Column("numero_documento", sa.String(length=30), nullable=False),
        sa.Column("primer_nombre", sa.String(length=100), nullable=False),
        sa.Column("segundo_nombre", sa.String(length=100), nullable=True),
        sa.Column("primer_apellido", sa.String(length=100), nullable=False),
        sa.Column("segundo_apellido", sa.String(length=100), nullable=True),
        sa.Column("fecha_nacimiento", sa.Date(), nullable=True),
        sa.Column("id_sexo", sa.UUID(), nullable=True),
        sa.Column("telefono", sa.String(length=30), nullable=True),
        sa.Column("fecha_actualizacion_origen", sa.DateTime(timezone=True), nullable=True),
        sa.Column("hash_origen", sa.String(length=64), nullable=True),
        sa.Column("fecha_sincronizacion", sa.DateTime(timezone=True), nullable=True),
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
            ["id_sexo"],
            ["billing.sexos.id_sexo"],
            name=op.f("fk_pacientes_id_sexo"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["id_tipo_documento"],
            ["billing.tipos_documentos.id_tipo_documento"],
            name=op.f("fk_pacientes_id_tipo_documento"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id_paciente", name=op.f("pk_pacientes")),
        sa.UniqueConstraint("id_origen", name=op.f("uq_pacientes_id_origen")),
        sa.UniqueConstraint("id_tipo_documento", "numero_documento", name="uq_pacientes_documento"),
        schema="billing",
    )
    op.create_index(
        op.f("ix_pacientes_id_sexo"), "pacientes", ["id_sexo"], unique=False, schema="billing"
    )
    op.create_table(
        "admisiones",
        sa.Column("id_admision", sa.UUID(), nullable=False),
        sa.Column("id_origen", sa.BigInteger(), nullable=False),
        sa.Column("numero_admision", sa.String(length=30), nullable=True),
        sa.Column("numero_factura", sa.Text(), nullable=True),
        sa.Column("id_empresa", sa.UUID(), nullable=False),
        sa.Column("id_paciente", sa.UUID(), nullable=False),
        sa.Column("fecha_admision", sa.DateTime(timezone=True), nullable=False),
        sa.Column("valor_total", sa.Numeric(precision=18, scale=3), nullable=False),
        sa.Column("id_estado_origen", sa.UUID(), nullable=True),
        sa.Column(
            "id_estado_gestion",
            sa.UUID(),
            server_default="0b6f1a10-0000-4000-8000-000000000001",
            nullable=False,
        ),
        sa.Column("fecha_entrega_soportes", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id_usuario_envia", sa.UUID(), nullable=True),
        sa.Column("fecha_actualizacion_origen", sa.DateTime(timezone=True), nullable=True),
        sa.Column("hash_origen", sa.String(length=64), nullable=True),
        sa.Column("fecha_sincronizacion", sa.DateTime(timezone=True), nullable=True),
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
        sa.CheckConstraint("valor_total >= 0", name=op.f("ck_admisiones_valor_total_no_negativo")),
        sa.ForeignKeyConstraint(
            ["id_empresa"],
            ["billing.empresas.id_empresa"],
            name=op.f("fk_admisiones_id_empresa"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["id_estado_gestion"],
            ["billing.estados_gestion.id_estado_gestion"],
            name=op.f("fk_admisiones_id_estado_gestion"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["id_estado_origen"],
            ["billing.estados_origen.id_estado_origen"],
            name=op.f("fk_admisiones_id_estado_origen"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["id_paciente"],
            ["billing.pacientes.id_paciente"],
            name=op.f("fk_admisiones_id_paciente"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id_admision", name=op.f("pk_admisiones")),
        sa.UniqueConstraint("id_origen", name=op.f("uq_admisiones_id_origen")),
        sa.UniqueConstraint("numero_admision", name=op.f("uq_admisiones_numero_admision")),
        schema="billing",
    )
    op.create_index(
        "ix_admisiones_fecha_admision",
        "admisiones",
        ["fecha_admision"],
        unique=False,
        schema="billing",
    )
    op.create_index(
        op.f("ix_admisiones_id_empresa"),
        "admisiones",
        ["id_empresa"],
        unique=False,
        schema="billing",
    )
    op.create_index(
        op.f("ix_admisiones_id_estado_gestion"),
        "admisiones",
        ["id_estado_gestion"],
        unique=False,
        schema="billing",
    )
    op.create_index(
        op.f("ix_admisiones_id_estado_origen"),
        "admisiones",
        ["id_estado_origen"],
        unique=False,
        schema="billing",
    )
    op.create_index(
        op.f("ix_admisiones_id_paciente"),
        "admisiones",
        ["id_paciente"],
        unique=False,
        schema="billing",
    )
    op.create_index(
        "ix_admisiones_numero_factura",
        "admisiones",
        ["numero_factura"],
        unique=False,
        schema="billing",
    )
    op.create_table(
        "transacciones",
        sa.Column("id_transaccion", sa.UUID(), nullable=False),
        sa.Column("id_origen", sa.BigInteger(), nullable=False),
        sa.Column("numero_transaccion", sa.String(length=30), nullable=True),
        sa.Column("numero_factura", sa.String(length=50), nullable=True),
        sa.Column("id_empresa", sa.UUID(), nullable=False),
        sa.Column("id_paciente", sa.UUID(), nullable=False),
        sa.Column("fecha_transaccion", sa.DateTime(timezone=True), nullable=False),
        sa.Column("valor_total", sa.Numeric(precision=18, scale=3), nullable=False),
        sa.Column("valor_liquidado_paciente", sa.Numeric(precision=18, scale=3), nullable=False),
        sa.Column(
            "valor_cargo_entidad",
            sa.Numeric(precision=18, scale=3),
            sa.Computed("valor_total - valor_liquidado_paciente", persisted=True),
            nullable=False,
        ),
        sa.Column("id_estado_origen", sa.UUID(), nullable=True),
        sa.Column(
            "id_estado_gestion",
            sa.UUID(),
            server_default="0b6f1a10-0000-4000-8000-000000000001",
            nullable=False,
        ),
        sa.Column("fecha_entrega_soportes", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id_usuario_envia", sa.UUID(), nullable=True),
        sa.Column("fecha_actualizacion_origen", sa.DateTime(timezone=True), nullable=True),
        sa.Column("hash_origen", sa.String(length=64), nullable=True),
        sa.Column("fecha_sincronizacion", sa.DateTime(timezone=True), nullable=True),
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
        sa.CheckConstraint(
            "valor_liquidado_paciente >= 0",
            name=op.f("ck_transacciones_valor_liquidado_no_negativo"),
        ),
        sa.CheckConstraint(
            "valor_total >= 0", name=op.f("ck_transacciones_valor_total_no_negativo")
        ),
        sa.ForeignKeyConstraint(
            ["id_empresa"],
            ["billing.empresas.id_empresa"],
            name=op.f("fk_transacciones_id_empresa"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["id_estado_gestion"],
            ["billing.estados_gestion.id_estado_gestion"],
            name=op.f("fk_transacciones_id_estado_gestion"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["id_estado_origen"],
            ["billing.estados_origen.id_estado_origen"],
            name=op.f("fk_transacciones_id_estado_origen"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["id_paciente"],
            ["billing.pacientes.id_paciente"],
            name=op.f("fk_transacciones_id_paciente"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id_transaccion", name=op.f("pk_transacciones")),
        sa.UniqueConstraint("id_origen", name=op.f("uq_transacciones_id_origen")),
        sa.UniqueConstraint("numero_transaccion", name=op.f("uq_transacciones_numero_transaccion")),
        schema="billing",
    )
    op.create_index(
        "ix_transacciones_fecha_transaccion",
        "transacciones",
        ["fecha_transaccion"],
        unique=False,
        schema="billing",
    )
    op.create_index(
        op.f("ix_transacciones_id_empresa"),
        "transacciones",
        ["id_empresa"],
        unique=False,
        schema="billing",
    )
    op.create_index(
        op.f("ix_transacciones_id_estado_gestion"),
        "transacciones",
        ["id_estado_gestion"],
        unique=False,
        schema="billing",
    )
    op.create_index(
        op.f("ix_transacciones_id_estado_origen"),
        "transacciones",
        ["id_estado_origen"],
        unique=False,
        schema="billing",
    )
    op.create_index(
        op.f("ix_transacciones_id_paciente"),
        "transacciones",
        ["id_paciente"],
        unique=False,
        schema="billing",
    )
    op.create_index(
        "ix_transacciones_numero_factura",
        "transacciones",
        ["numero_factura"],
        unique=False,
        schema="billing",
    )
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
    bind = op.get_bind()
    for status_id, code, name in MANAGEMENT_STATUSES:
        bind.execute(
            sa.text(
                "INSERT INTO billing.estados_gestion (id_estado_gestion, codigo, nombre) "
                "VALUES (:id, :code, :name) ON CONFLICT (codigo) DO NOTHING"
            ),
            {"id": status_id, "code": code, "name": name},
        )


def downgrade() -> None:
    op.drop_index(
        op.f("ix_devoluciones_transacciones_id_transaccion"),
        table_name="devoluciones_transacciones",
        schema="billing",
    )
    op.drop_index(
        op.f("ix_devoluciones_transacciones_id_estado_devolucion"),
        table_name="devoluciones_transacciones",
        schema="billing",
    )
    op.drop_table("devoluciones_transacciones", schema="billing")
    op.drop_index(
        op.f("ix_devoluciones_admisiones_id_estado_devolucion"),
        table_name="devoluciones_admisiones",
        schema="billing",
    )
    op.drop_index(
        op.f("ix_devoluciones_admisiones_id_admision"),
        table_name="devoluciones_admisiones",
        schema="billing",
    )
    op.drop_table("devoluciones_admisiones", schema="billing")
    op.drop_index("ix_transacciones_numero_factura", table_name="transacciones", schema="billing")
    op.drop_index(
        op.f("ix_transacciones_id_paciente"), table_name="transacciones", schema="billing"
    )
    op.drop_index(
        op.f("ix_transacciones_id_estado_origen"), table_name="transacciones", schema="billing"
    )
    op.drop_index(
        op.f("ix_transacciones_id_estado_gestion"), table_name="transacciones", schema="billing"
    )
    op.drop_index(op.f("ix_transacciones_id_empresa"), table_name="transacciones", schema="billing")
    op.drop_index(
        "ix_transacciones_fecha_transaccion", table_name="transacciones", schema="billing"
    )
    op.drop_table("transacciones", schema="billing")
    op.drop_index("ix_admisiones_numero_factura", table_name="admisiones", schema="billing")
    op.drop_index(op.f("ix_admisiones_id_paciente"), table_name="admisiones", schema="billing")
    op.drop_index(op.f("ix_admisiones_id_estado_origen"), table_name="admisiones", schema="billing")
    op.drop_index(
        op.f("ix_admisiones_id_estado_gestion"), table_name="admisiones", schema="billing"
    )
    op.drop_index(op.f("ix_admisiones_id_empresa"), table_name="admisiones", schema="billing")
    op.drop_index("ix_admisiones_fecha_admision", table_name="admisiones", schema="billing")
    op.drop_table("admisiones", schema="billing")
    op.drop_index(op.f("ix_pacientes_id_sexo"), table_name="pacientes", schema="billing")
    op.drop_table("pacientes", schema="billing")
    op.drop_index("ix_empresas_nit_empresa", table_name="empresas", schema="billing")
    op.drop_index(op.f("ix_empresas_id_tipo_empresa"), table_name="empresas", schema="billing")
    op.drop_table("empresas", schema="billing")
    op.drop_table("tipos_empresas", schema="billing")
    op.drop_table("tipos_documentos", schema="billing")
    op.drop_table("sexos", schema="billing")
    op.drop_table("estados_origen", schema="billing")
    op.drop_table("estados_gestion", schema="billing")
    op.drop_table("estados_devoluciones", schema="billing")
    op.drop_index(
        "ix_ejecuciones_sincronizacion_consulta_iniciada",
        table_name="ejecuciones_sincronizacion",
        schema="billing",
    )
    op.drop_table("ejecuciones_sincronizacion", schema="billing")
    op.execute("DROP SCHEMA billing")
