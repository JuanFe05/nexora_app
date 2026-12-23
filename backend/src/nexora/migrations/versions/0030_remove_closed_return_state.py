"""Remove the CERRADA return state: ACEPTADA, REEMPLAZADA and CANCELADA are terminal.

Historical CERRADA rows are classified by origin: cancelled in pre-audit -> CANCELADA,
superseded by a new return (resultado NUEVA_DEVOLUCION) -> REEMPLAZADA, any other -> ACEPTADA.
Audit events are untouched. Downgrade folds the new terminal states back into CERRADA.
"""

from alembic import op

revision = "0030_remove_closed_state"
down_revision = "0029_return_trace_permission"
branch_labels = None
depends_on = None

_NEW = "('PENDIENTE','EN_GESTION','REENVIADA','ACEPTADA','REEMPLAZADA','CANCELADA')"
_OLD = "('PENDIENTE','EN_GESTION','REENVIADA','ACEPTADA','CERRADA')"
_CK = "ck_devoluciones_estado"


def _swap(allowed: str) -> None:
    op.execute(f"ALTER TABLE billing.devoluciones DROP CONSTRAINT {_CK}")
    op.execute(
        f"ALTER TABLE billing.devoluciones ADD CONSTRAINT {_CK} CHECK (estado IN {allowed})"
    )


def upgrade() -> None:
    op.execute(f"ALTER TABLE billing.devoluciones DROP CONSTRAINT {_CK}")
    op.execute(
        "UPDATE billing.devoluciones SET estado = CASE "
        "WHEN estado_revision = 'CANCELADA' THEN 'CANCELADA' "
        "WHEN resultado_revision = 'NUEVA_DEVOLUCION' THEN 'REEMPLAZADA' "
        "ELSE 'ACEPTADA' END WHERE estado = 'CERRADA'"
    )
    op.execute(
        f"ALTER TABLE billing.devoluciones ADD CONSTRAINT {_CK} CHECK (estado IN {_NEW})"
    )


def downgrade() -> None:
    op.execute(f"ALTER TABLE billing.devoluciones DROP CONSTRAINT {_CK}")
    op.execute(
        "UPDATE billing.devoluciones SET estado = 'CERRADA' "
        "WHERE estado IN ('REEMPLAZADA','CANCELADA')"
    )
    op.execute(f"ALTER TABLE billing.devoluciones ADD CONSTRAINT {_CK} CHECK (estado IN {_OLD})")
