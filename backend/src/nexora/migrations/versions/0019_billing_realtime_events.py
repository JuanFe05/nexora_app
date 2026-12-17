"""Transactional realtime events and notification context."""
from alembic import op

revision = "0019_billing_realtime_events"
down_revision = "0018_billing_general_returns"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
        CREATE TABLE billing.eventos_tiempo_real (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            id_usuario uuid NULL,
            alcance varchar(12) NULL CHECK (alcance IN ('AUXILIAR')),
            tipo varchar(40) NOT NULL,
            datos jsonb NOT NULL,
            fecha timestamptz NOT NULL DEFAULT now(),
            CHECK (id_usuario IS NOT NULL OR alcance IS NOT NULL)
        )
    """)
    op.execute("CREATE INDEX ix_realtime_user ON billing.eventos_tiempo_real (id_usuario, id)")
    op.execute("CREATE INDEX ix_realtime_scope ON billing.eventos_tiempo_real (alcance, id)")
    op.execute("ALTER TABLE billing.notificaciones ADD COLUMN datos jsonb NULL")


def downgrade():
    op.execute("ALTER TABLE billing.notificaciones DROP COLUMN datos")
    op.execute("DROP TABLE billing.eventos_tiempo_real")
