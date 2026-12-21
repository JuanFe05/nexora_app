"""Add the two derived Radicador management states to the catalog only."""
from alembic import op
import sqlalchemy as sa

revision = "0026_management_display_states"
down_revision = "0025_remove_no_procede"
branch_labels = None
depends_on = None

STATUSES = (
    ("0b6f1a10-0000-4000-8000-000000000006", "PENDIENTE_REVISION", "Pendiente de revisión"),
    ("0b6f1a10-0000-4000-8000-000000000007", "PENDIENTE_DEVOLUCION", "Pendiente devolución"),
)


def upgrade() -> None:
    # 0012 removed the code CHECK. Audit/active defaults match the original five seeds.
    bind = op.get_bind()
    for status_id, code, name in STATUSES:
        bind.execute(sa.text(
            "INSERT INTO billing.estados_gestion (id_estado_gestion, codigo, nombre) "
            "VALUES (:id, :code, :name)"
        ), {"id": status_id, "code": code, "name": name})


def downgrade() -> None:
    bind = op.get_bind()
    for status_id, _, _ in STATUSES:
        bind.execute(sa.text(
            "DELETE FROM billing.estados_gestion WHERE id_estado_gestion = :id"
        ), {"id": status_id})
