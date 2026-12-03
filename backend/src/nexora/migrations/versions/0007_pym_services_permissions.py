"""Traslada el permiso de BAI Nutricion CYD al modulo independiente ``pym_services``.

Renombra ``statistics.administrative.bai_nutricion_cyd.view`` a
``pym_services.reports.bai_nutricion_cyd.view`` conservando el ``id`` y, con el, las asignaciones
existentes en ``rol_permiso``. Si el codigo nuevo ya existe (siembra previa), transfiere los enlaces
sin duplicarlos y elimina el codigo antiguo. Es idempotente. El permiso de Atencion Gestantes lo
siembra la inicializacion de acceso (solo ADMINISTRADOR).

Revision ID: 0007_pym_services_permissions
Revises: 0006_required_password_change
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0007_pym_services_permissions"
down_revision: str | None = "0006_required_password_change"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

OLD = "statistics.administrative.bai_nutricion_cyd.view"
NEW = "pym_services.reports.bai_nutricion_cyd.view"

_NEW_EXISTS = sa.text("SELECT id FROM iam.permiso WHERE codigo = :code")
_RENAME = sa.text(
    "UPDATE iam.permiso SET codigo = :new, modulo = 'pym_services', fecha_actualizacion = now() "
    "WHERE codigo = :old"
)
_TRANSFER = sa.text(
    "INSERT INTO iam.rol_permiso (rol_id, permiso_id) "
    "SELECT rp.rol_id, :new_id FROM iam.rol_permiso rp "
    "JOIN iam.permiso p ON p.id = rp.permiso_id WHERE p.codigo = :old "
    "ON CONFLICT DO NOTHING"
)
_DELETE = sa.text("DELETE FROM iam.permiso WHERE codigo = :old")
_REVERT = sa.text(
    "UPDATE iam.permiso SET codigo = :old, modulo = 'statistics', fecha_actualizacion = now() "
    "WHERE codigo = :new"
)


def upgrade() -> None:
    bind = op.get_bind()
    new_id = bind.execute(_NEW_EXISTS, {"code": NEW}).scalar()
    if new_id is None:
        bind.execute(_RENAME, {"old": OLD, "new": NEW})
        return
    bind.execute(_TRANSFER, {"old": OLD, "new_id": new_id})
    bind.execute(_DELETE, {"old": OLD})  # rol_permiso cae en cascada


def downgrade() -> None:
    op.get_bind().execute(_REVERT, {"old": OLD, "new": NEW})
