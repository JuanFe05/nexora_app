"""Close cancelled returns without changing their review or audit history."""

from alembic import op

revision = "0027_close_cancelled_returns"
down_revision = "0026_management_display_states"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        "UPDATE billing.devoluciones SET estado = 'CERRADA' "
        "WHERE estado = 'PENDIENTE' AND estado_revision = 'CANCELADA'"
    )


def downgrade() -> None:
    # The former lifecycle state cannot be recovered safely.
    pass
