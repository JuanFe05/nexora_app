"""Remove No procede, converting existing returns to Cancelada.

Audit events retain their original action, actor, date and note.
Downgrade restores the wider CHECK and permission row only: deleted role/user
assignments and the original review states cannot be restored.
"""

from alembic import op

revision = "0025_remove_no_procede"
down_revision = "0024_drop_return_decision"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        "UPDATE billing.devoluciones SET estado_revision = 'CANCELADA' "
        "WHERE estado_revision = 'NO_PROCEDE'"
    )
    op.drop_constraint(op.f("ck_devoluciones_estado_revision"), "devoluciones",
                       schema="billing", type_="check")
    op.create_check_constraint(
        op.f("ck_devoluciones_estado_revision"), "devoluciones",
        "estado_revision IN ('PENDIENTE_REVISION','APROBADA','CANCELADA')", schema="billing",
    )
    op.execute(
        "DELETE FROM iam.rol_permiso WHERE permiso_id IN "
        "(SELECT id FROM iam.permiso WHERE codigo = 'facturacion.devoluciones.rechazar')"
    )
    op.execute(
        "DELETE FROM iam.permiso_usuario WHERE permiso_id IN "
        "(SELECT id FROM iam.permiso WHERE codigo = 'facturacion.devoluciones.rechazar')"
    )
    op.execute("DELETE FROM iam.permiso WHERE codigo = 'facturacion.devoluciones.rechazar'")


def downgrade() -> None:
    op.drop_constraint(op.f("ck_devoluciones_estado_revision"), "devoluciones",
                       schema="billing", type_="check")
    op.create_check_constraint(
        op.f("ck_devoluciones_estado_revision"), "devoluciones",
        "estado_revision IN ('PENDIENTE_REVISION','APROBADA','NO_PROCEDE','CANCELADA')",
        schema="billing",
    )
    op.execute(
        "INSERT INTO iam.permiso (id, codigo, nombre, modulo, descripcion) "
        "VALUES (gen_random_uuid(), 'facturacion.devoluciones.rechazar', "
        "'Marcar devoluciones como no proceden', 'facturacion', "
        "'Marcar devoluciones como no proceden') ON CONFLICT (codigo) DO NOTHING"
    )
