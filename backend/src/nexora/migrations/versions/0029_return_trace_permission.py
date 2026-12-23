"""Add `facturacion.devoluciones.trazabilidad` (process traceability and history of returns).

Every role that already reaches returns (crear, corregir, preauditar, gestionar) keeps seeing
the traceability, except AUX_ASESORES. ADMINISTRADOR receives it too. Users holding a granted
override of any of those return permissions keep it as a granted override. Downgrade removes
the permission; its role and user rows cascade.
"""

from alembic import op

revision = "0029_return_trace_permission"
down_revision = "0028_per_catalog_permissions"
branch_labels = None
depends_on = None

_CODE = "facturacion.devoluciones.trazabilidad"
_NAME = "Consultar la trazabilidad e historial de devoluciones"
_SOURCES = (
    "'facturacion.devoluciones.crear', 'facturacion.devoluciones.corregir', "
    "'facturacion.devoluciones.preauditar', 'facturacion.devoluciones.gestionar'"
)
_NEW_ID = f"(SELECT id FROM iam.permiso WHERE codigo = '{_CODE}')"


def upgrade() -> None:
    op.execute(
        "INSERT INTO iam.permiso (id, codigo, nombre, modulo, descripcion) "
        f"VALUES (gen_random_uuid(), '{_CODE}', '{_NAME}', 'facturacion', '{_NAME}') "
        "ON CONFLICT (codigo) DO NOTHING"
    )
    op.execute(
        "INSERT INTO iam.rol_permiso (rol_id, permiso_id) "
        f"SELECT DISTINCT rp.rol_id, {_NEW_ID} FROM iam.rol_permiso rp "
        "JOIN iam.permiso p ON p.id = rp.permiso_id JOIN iam.rol r ON r.id = rp.rol_id "
        f"WHERE p.codigo IN ({_SOURCES}) AND r.codigo <> 'AUX_ASESORES' "
        "ON CONFLICT DO NOTHING"
    )
    op.execute(
        "INSERT INTO iam.rol_permiso (rol_id, permiso_id) "
        f"SELECT r.id, {_NEW_ID} FROM iam.rol r WHERE r.codigo = 'ADMINISTRADOR' "
        "ON CONFLICT DO NOTHING"
    )
    op.execute(
        "INSERT INTO iam.permiso_usuario (usuario_id, permiso_id, tipo, asignado_por, "
        "fecha_creacion) "
        f"SELECT DISTINCT pu.usuario_id, {_NEW_ID}, 'otorgado', pu.asignado_por, "
        "pu.fecha_creacion FROM iam.permiso_usuario pu "
        "JOIN iam.permiso p ON p.id = pu.permiso_id "
        f"WHERE p.codigo IN ({_SOURCES}) AND pu.tipo = 'otorgado' ON CONFLICT DO NOTHING"
    )


def downgrade() -> None:
    op.execute(f"DELETE FROM iam.permiso WHERE codigo = '{_CODE}'")
