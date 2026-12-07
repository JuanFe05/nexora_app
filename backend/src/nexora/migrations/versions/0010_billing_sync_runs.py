"""Extend billing synchronization history with queueing, details and worker heartbeat.

Revision ID: 0010_billing_sync_runs
Revises: 0009_billing_schema
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0010_billing_sync_runs"
down_revision: str | None = "0009_billing_schema"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "billing"
RUNS = "ejecuciones_sincronizacion"
DETAILS = "ejecuciones_sincronizacion_detalle"
WORKER = "sincronizacion_worker_estado"
TS = sa.DateTime(timezone=True)

LEGACY_INDEX = f"ix_{RUNS}_consulta_iniciada"
HISTORY_INDEX = f"ix_{RUNS}_solicitada_en"
ACTIVE_INDEX = f"uq_{RUNS}_activa"
AUTOMATIC_INDEX = f"uq_{RUNS}_automatica_fecha"

SCOPE_CHECK = f"ck_{RUNS}_consulta_valida"
STATUS_CHECK = f"ck_{RUNS}_estado_valido"
TYPE_CHECK = f"ck_{RUNS}_tipo_valido"
DATE_CHECK = f"ck_{RUNS}_automatica_fecha"


def upgrade() -> None:
    op.drop_constraint(op.f(SCOPE_CHECK), RUNS, type_="check", schema=SCHEMA)
    op.drop_constraint(op.f(STATUS_CHECK), RUNS, type_="check", schema=SCHEMA)
    op.add_column(
        RUNS,
        sa.Column("tipo_ejecucion", sa.String(12), nullable=False, server_default="MANUAL"),
        schema=SCHEMA,
    )
    op.add_column(RUNS, sa.Column("solicitada_en", TS), schema=SCHEMA)
    op.add_column(RUNS, sa.Column("fecha_programada", sa.Date()), schema=SCHEMA)
    op.add_column(RUNS, sa.Column("id_usuario_solicita", sa.UUID()), schema=SCHEMA)
    op.execute(
        """
        UPDATE billing.ejecuciones_sincronizacion
        SET consulta = CASE consulta
                WHEN 'catalogos' THEN 'COMPLETA'
                WHEN 'empresas_pacientes' THEN 'COMPLETA'
                WHEN 'admisiones' THEN 'ADMISIONES'
                WHEN 'transacciones' THEN 'TRANSACCIONES'
            END,
            estado = CASE estado
                WHEN 'EN_CURSO' THEN 'RUNNING'
                WHEN 'OK' THEN 'SUCCESS'
                WHEN 'PARCIAL' THEN 'PARTIAL'
                WHEN 'ERROR' THEN 'FAILED'
            END,
            solicitada_en = iniciada_en
        """
    )
    op.alter_column(
        RUNS, "solicitada_en", nullable=False, server_default=sa.func.now(), schema=SCHEMA
    )
    op.alter_column(RUNS, "iniciada_en", nullable=True, server_default=None, schema=SCHEMA)
    op.create_check_constraint(
        op.f(SCOPE_CHECK),
        RUNS,
        "consulta IN ('COMPLETA','ADMISIONES','TRANSACCIONES')",
        schema=SCHEMA,
    )
    op.create_check_constraint(
        op.f(STATUS_CHECK),
        RUNS,
        "estado IN ('PENDING','RUNNING','SUCCESS','PARTIAL','FAILED')",
        schema=SCHEMA,
    )
    op.create_check_constraint(
        op.f(TYPE_CHECK), RUNS, "tipo_ejecucion IN ('MANUAL','AUTOMATICA')", schema=SCHEMA
    )
    op.create_check_constraint(
        op.f(DATE_CHECK),
        RUNS,
        "tipo_ejecucion <> 'AUTOMATICA' OR fecha_programada IS NOT NULL",
        schema=SCHEMA,
    )
    op.drop_index(LEGACY_INDEX, table_name=RUNS, schema=SCHEMA)
    op.create_index(HISTORY_INDEX, RUNS, [sa.text("solicitada_en DESC")], schema=SCHEMA)
    # If multiple legacy runs are still active, fail atomically instead of changing their outcomes.
    op.create_index(
        ACTIVE_INDEX,
        RUNS,
        [sa.text("(1)")],
        unique=True,
        schema=SCHEMA,
        postgresql_where=sa.text("estado IN ('PENDING','RUNNING')"),
    )
    op.create_index(
        AUTOMATIC_INDEX,
        RUNS,
        ["fecha_programada"],
        unique=True,
        schema=SCHEMA,
        postgresql_where=sa.text("tipo_ejecucion = 'AUTOMATICA'"),
    )

    op.create_table(
        DETAILS,
        sa.Column("id_detalle", sa.UUID(), nullable=False),
        sa.Column("id_ejecucion", sa.UUID(), nullable=False),
        sa.Column("entidad", sa.String(30), nullable=False),
        sa.Column("orden", sa.SmallInteger(), nullable=False),
        sa.Column("estado", sa.String(10), nullable=False, server_default="PENDING"),
        sa.Column("leidos", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("insertados", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("actualizados", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("sin_cambios", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("con_error", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("mensaje_error", sa.Text()),
        sa.Column("iniciada_en", TS),
        sa.Column("finalizada_en", TS),
        sa.Column("fecha_creacion", TS, nullable=False, server_default=sa.func.now()),
        sa.Column("fecha_actualizacion", TS, nullable=False, server_default=sa.func.now()),
        sa.PrimaryKeyConstraint("id_detalle", name=op.f(f"pk_{DETAILS}")),
        sa.ForeignKeyConstraint(
            ["id_ejecucion"],
            [f"{SCHEMA}.{RUNS}.id_ejecucion"],
            name=op.f(f"fk_{DETAILS}_id_ejecucion"),
            ondelete="CASCADE",
        ),
        sa.UniqueConstraint("id_ejecucion", "entidad", name=f"uq_{DETAILS}_ejecucion_entidad"),
        sa.CheckConstraint(
            "entidad IN ('tipos_empresas','tipos_documentos','sexos','estados_origen',"
            "'empresas','pacientes','admisiones','transacciones')",
            name=op.f(f"ck_{DETAILS}_entidad_valida"),
        ),
        sa.CheckConstraint("orden BETWEEN 1 AND 8", name=op.f(f"ck_{DETAILS}_orden_valido")),
        sa.CheckConstraint(
            "estado IN ('PENDING','RUNNING','SUCCESS','PARTIAL','FAILED','SKIPPED')",
            name=op.f(f"ck_{DETAILS}_estado_valido"),
        ),
        schema=SCHEMA,
    )
    op.create_index(op.f(f"ix_{DETAILS}_id_ejecucion"), DETAILS, ["id_ejecucion"], schema=SCHEMA)
    op.create_table(
        WORKER,
        sa.Column("id", sa.SmallInteger(), nullable=False, autoincrement=False),
        sa.Column("ultimo_latido", TS, nullable=False),
        sa.Column("iniciado_en", TS, nullable=False),
        sa.Column("automatica_habilitada", sa.Boolean(), nullable=False),
        sa.PrimaryKeyConstraint("id", name=op.f(f"pk_{WORKER}")),
        sa.CheckConstraint("id = 1", name=op.f(f"ck_{WORKER}_id_unico")),
        schema=SCHEMA,
    )


def downgrade() -> None:
    op.drop_table(WORKER, schema=SCHEMA)
    op.drop_table(DETAILS, schema=SCHEMA)
    for index in (HISTORY_INDEX, ACTIVE_INDEX, AUTOMATIC_INDEX):
        op.drop_index(index, table_name=RUNS, schema=SCHEMA)
    for constraint in (SCOPE_CHECK, STATUS_CHECK, TYPE_CHECK, DATE_CHECK):
        op.drop_constraint(op.f(constraint), RUNS, type_="check", schema=SCHEMA)

    # COMPLETA collapses two legacy scopes, and 0009 has no unstarted status or timestamp.
    op.execute(
        """
        UPDATE billing.ejecuciones_sincronizacion
        SET consulta = CASE consulta
                WHEN 'COMPLETA' THEN 'catalogos'
                WHEN 'ADMISIONES' THEN 'admisiones'
                WHEN 'TRANSACCIONES' THEN 'transacciones'
            END,
            estado = CASE estado
                WHEN 'PENDING' THEN 'EN_CURSO'
                WHEN 'RUNNING' THEN 'EN_CURSO'
                WHEN 'SUCCESS' THEN 'OK'
                WHEN 'PARTIAL' THEN 'PARCIAL'
                WHEN 'FAILED' THEN 'ERROR'
            END,
            iniciada_en = COALESCE(iniciada_en, solicitada_en)
        """
    )
    op.alter_column(
        RUNS, "iniciada_en", nullable=False, server_default=sa.func.now(), schema=SCHEMA
    )
    for column in ("tipo_ejecucion", "solicitada_en", "fecha_programada", "id_usuario_solicita"):
        op.drop_column(RUNS, column, schema=SCHEMA)
    op.create_check_constraint(
        op.f(SCOPE_CHECK),
        RUNS,
        "consulta IN ('catalogos','empresas_pacientes','admisiones','transacciones')",
        schema=SCHEMA,
    )
    op.create_check_constraint(
        op.f(STATUS_CHECK), RUNS, "estado IN ('EN_CURSO','OK','PARCIAL','ERROR')", schema=SCHEMA
    )
    op.create_index(LEGACY_INDEX, RUNS, ["consulta", "iniciada_en"], schema=SCHEMA)
