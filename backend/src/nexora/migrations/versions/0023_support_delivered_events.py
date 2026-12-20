"""Allow catalog-permission-scoped support delivery events."""
from alembic import op

revision = "0023_support_delivered_events"
down_revision = "0022_billing_return_preaudit"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
        ALTER TABLE billing.eventos_tiempo_real
        DROP CONSTRAINT eventos_tiempo_real_alcance_check,
        ADD CONSTRAINT eventos_tiempo_real_alcance_check
        CHECK (alcance IN ('AUXILIAR', 'CATALOGOS'))
    """)


def downgrade():
    # Only the new audience is removed; all existing return/notification events survive.
    op.execute("DELETE FROM billing.eventos_tiempo_real WHERE alcance = 'CATALOGOS'")
    op.execute("""
        ALTER TABLE billing.eventos_tiempo_real
        DROP CONSTRAINT eventos_tiempo_real_alcance_check,
        ADD CONSTRAINT eventos_tiempo_real_alcance_check CHECK (alcance IN ('AUXILIAR'))
    """)
