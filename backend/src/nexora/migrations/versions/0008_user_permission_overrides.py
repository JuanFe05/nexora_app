"""Excepciones de permiso por usuario (`permiso_usuario`) y roles jerarquicos por area.

Crea `iam.permiso_usuario` (tipo 'otorgado' | 'revocado') y siembra, de forma idempotente, los
roles COOR_/AUX_ de estadistica, facturacion y asesores. Los permisos del catalogo y sus
asignaciones por defecto los materializa la siembra de arranque.

Revision ID: 0008_user_permission_overrides
Revises: 0007_pym_services_permissions
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

revision: str = "0008_user_permission_overrides"
down_revision: str | None = "0007_pym_services_permissions"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "iam"

ROLES: tuple[tuple[str, str, str], ...] = (
    ("COOR_ESTADISTICA", "Coordinador de estadistica", "Coordinacion de estadistica"),
    ("AUX_ESTADISTICA", "Auxiliar de estadistica", "Apoyo operativo de estadistica"),
    ("COOR_FACTURACION", "Coordinador de facturacion", "Coordinacion de facturacion"),
    ("AUX_FACTURACION", "Auxiliar de facturacion", "Apoyo operativo de facturacion"),
    ("COOR_ASESORES", "Coordinador de asesores", "Coordinacion de asesores"),
    ("AUX_ASESORES", "Auxiliar de asesores", "Apoyo operativo de asesores"),
)

_INSERT_ROLE = sa.text(
    "INSERT INTO iam.rol (id, codigo, nombre, descripcion) "
    "VALUES (:id, :code, :name, :description) ON CONFLICT (codigo) DO NOTHING"
)


def upgrade() -> None:
    op.create_table(
        "permiso_usuario",
        sa.Column("usuario_id", UUID(as_uuid=True), nullable=False),
        sa.Column("permiso_id", UUID(as_uuid=True), nullable=False),
        sa.Column("tipo", sa.String(length=20), nullable=False),
        sa.Column("asignado_por", UUID(as_uuid=True), nullable=True),
        sa.Column(
            "fecha_creacion",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.CheckConstraint(
            "tipo IN ('otorgado', 'revocado')", name="ck_permiso_usuario_tipo_valido"
        ),
        sa.ForeignKeyConstraint(
            ["usuario_id"],
            [f"{SCHEMA}.usuario.id"],
            name="fk_permiso_usuario_usuario_id",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["permiso_id"],
            [f"{SCHEMA}.permiso.id"],
            name="fk_permiso_usuario_permiso_id",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["asignado_por"],
            [f"{SCHEMA}.usuario.id"],
            name="fk_permiso_usuario_asignado_por",
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("usuario_id", "permiso_id", name="pk_permiso_usuario"),
        schema=SCHEMA,
    )
    op.create_index(
        "ix_permiso_usuario_permiso_id", "permiso_usuario", ["permiso_id"], schema=SCHEMA
    )

    bind = op.get_bind()
    for code, name, description in ROLES:
        bind.execute(
            _INSERT_ROLE,
            {"id": uuid.uuid4(), "code": code, "name": name, "description": description},
        )


def downgrade() -> None:
    op.drop_index("ix_permiso_usuario_permiso_id", table_name="permiso_usuario", schema=SCHEMA)
    op.drop_table("permiso_usuario", schema=SCHEMA)
    # Los roles sembrados no se eliminan: pueden tener usuarios asignados.
