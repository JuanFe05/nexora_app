"""Estados de gestion administrables y estados de devolucion iniciales.

- Elimina el CHECK que limitaba `estados_gestion.codigo` a cinco valores, para que el catalogo
  pueda crecer desde la aplicacion (los cinco estados iniciales se conservan).
- Deja `estados_devoluciones` con exactamente PENDIENTE, EN_PROCESO, SUBSANADA, REENVIADA y
  CERRADA. Un estado distinto solo se elimina si ninguna devolucion lo referencia.

Revision ID: 0012_billing_status_catalogs
Revises: 0011_billing_return_reasons
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0012_billing_status_catalogs"
down_revision: str | None = "0011_billing_return_reasons"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

#: Copia congelada (una migracion no importa codigo vivo).
RETURN_STATUSES = (
    ("PENDIENTE", "Pendiente"),
    ("EN_PROCESO", "En proceso"),
    ("SUBSANADA", "Subsanada"),
    ("REENVIADA", "Reenviada"),
    ("CERRADA", "Cerrada"),
)
MANAGEMENT_CODES = "('PENDIENTE','ENTREGADO','NO_FACTURABLE','DEVUELTO','ANULADO')"


def upgrade() -> None:
    # Migration 0009 named it with `op.f`; a create_all-built schema doubles the prefix.
    for name in (
        "ck_estados_gestion_codigo_valido",
        "ck_estados_gestion_ck_estados_gestion_codigo_valido",
    ):
        op.execute(f"ALTER TABLE billing.estados_gestion DROP CONSTRAINT IF EXISTS {name}")  # noqa: S608
    bind = op.get_bind()
    for code, name in RETURN_STATUSES:
        bind.execute(
            sa.text(
                "INSERT INTO billing.estados_devoluciones (id_estado_devolucion, codigo, nombre) "
                "VALUES (gen_random_uuid(), :code, :name) "
                "ON CONFLICT (codigo) DO UPDATE SET nombre = EXCLUDED.nombre, estado = true"
            ),
            {"code": code, "name": name},
        )
    bind.execute(
        sa.text(
            "DELETE FROM billing.estados_devoluciones s "
            "WHERE s.codigo NOT IN ('PENDIENTE','EN_PROCESO','SUBSANADA','REENVIADA','CERRADA') "
            "AND NOT EXISTS (SELECT 1 FROM billing.devoluciones_admisiones d "
            "WHERE d.id_estado_devolucion = s.id_estado_devolucion) "
            "AND NOT EXISTS (SELECT 1 FROM billing.devoluciones_transacciones d "
            "WHERE d.id_estado_devolucion = s.id_estado_devolucion)"
        )
    )


def downgrade() -> None:
    op.execute(
        "DELETE FROM billing.estados_gestion s "
        "WHERE s.codigo NOT IN ('PENDIENTE','ENTREGADO','NO_FACTURABLE','DEVUELTO','ANULADO') "
        "AND NOT EXISTS (SELECT 1 FROM billing.admisiones a "
        "WHERE a.id_estado_gestion = s.id_estado_gestion) "
        "AND NOT EXISTS (SELECT 1 FROM billing.transacciones t "
        "WHERE t.id_estado_gestion = s.id_estado_gestion)"
    )
    op.create_check_constraint(
        op.f("ck_estados_gestion_codigo_valido"),
        "estados_gestion",
        "codigo IN " + MANAGEMENT_CODES,
        schema="billing",
    )
