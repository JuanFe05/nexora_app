"""Split the shared catalog permissions into one permission per billing catalog.

`facturacion.catalogos.ver` / `.gestionar` are replaced by
`facturacion.catalogos.<catalogo>.ver` (11 catalogs) and `.gestionar` (the 3 own catalogs).
Every role and user override (granted AND revoked) that referenced an old permission is
copied to all its replacements, so nobody gains or loses access; admins can then narrow it.
Existing granular rows win on conflict. Downgrade restores the shared permissions from any
replacement still granted; per-catalog distinctions cannot be restored.
"""

from alembic import op

revision = "0028_per_catalog_permissions"
down_revision = "0027_close_cancelled_returns"
branch_labels = None
depends_on = None

_VIEW = "facturacion.catalogos.ver"
_MANAGE = "facturacion.catalogos.gestionar"
_CATALOGS = (
    ("admisiones", "Radicador Admisiones", False),
    ("transacciones", "Radicador Transacciones", False),
    ("empresas", "Empresas", False),
    ("pacientes", "Pacientes", False),
    ("tipos_empresas", "Tipos de empresas", False),
    ("tipos_documentos", "Tipos de documentos", False),
    ("sexos", "Sexos", False),
    ("estados_origen", "Estados de origen", False),
    ("estados_gestion", "Estados de gestion", True),
    ("estados_devoluciones", "Estados de devoluciones", True),
    ("motivos_devoluciones", "Motivos de devoluciones", True),
)


def _new(action: str) -> list[tuple[str, str]]:
    verb = "Consultar" if action == "ver" else "Administrar"
    return [
        (f"facturacion.catalogos.{key}.{action}", f"{verb} {label}")
        for key, label, editable in _CATALOGS
        if action == "ver" or editable
    ]


def _codes(rows: list[tuple[str, str]]) -> str:
    return ", ".join(f"'{code}'" for code, _ in rows)


def upgrade() -> None:
    for old, action in ((_VIEW, "ver"), (_MANAGE, "gestionar")):
        rows = _new(action)
        for code, name in rows:
            op.execute(
                "INSERT INTO iam.permiso (id, codigo, nombre, modulo, descripcion) "
                f"VALUES (gen_random_uuid(), '{code}', '{name}', 'facturacion', '{name}') "
                "ON CONFLICT (codigo) DO NOTHING"
            )
        new_ids = f"(SELECT id, codigo FROM iam.permiso WHERE codigo IN ({_codes(rows)}))"
        old_id = f"(SELECT id FROM iam.permiso WHERE codigo = '{old}')"
        op.execute(
            "INSERT INTO iam.rol_permiso (rol_id, permiso_id) "
            f"SELECT rp.rol_id, n.id FROM iam.rol_permiso rp CROSS JOIN {new_ids} n "
            f"WHERE rp.permiso_id = {old_id} ON CONFLICT DO NOTHING"
        )
        op.execute(
            "INSERT INTO iam.permiso_usuario (usuario_id, permiso_id, tipo, asignado_por, "
            "fecha_creacion) "
            "SELECT pu.usuario_id, n.id, pu.tipo, pu.asignado_por, pu.fecha_creacion "
            f"FROM iam.permiso_usuario pu CROSS JOIN {new_ids} n "
            f"WHERE pu.permiso_id = {old_id} ON CONFLICT DO NOTHING"
        )
        # Rows cascade with the permission (rol_permiso / permiso_usuario FKs).
        op.execute(f"DELETE FROM iam.permiso WHERE codigo = '{old}'")


def downgrade() -> None:
    for old, action, name in (
        (_VIEW, "ver", "Consultar catalogos de facturacion"),
        (_MANAGE, "gestionar", "Administrar catalogos propios de facturacion"),
    ):
        rows = _new(action)
        op.execute(
            "INSERT INTO iam.permiso (id, codigo, nombre, modulo, descripcion) "
            f"VALUES (gen_random_uuid(), '{old}', '{name}', 'facturacion', '{name}') "
            "ON CONFLICT (codigo) DO NOTHING"
        )
        old_id = f"(SELECT id FROM iam.permiso WHERE codigo = '{old}')"
        new_ids = f"(SELECT id FROM iam.permiso WHERE codigo IN ({_codes(rows)}))"
        op.execute(
            "INSERT INTO iam.rol_permiso (rol_id, permiso_id) "
            f"SELECT DISTINCT rp.rol_id, {old_id} FROM iam.rol_permiso rp "
            f"WHERE rp.permiso_id IN {new_ids} ON CONFLICT DO NOTHING"
        )
        op.execute(
            "INSERT INTO iam.permiso_usuario (usuario_id, permiso_id, tipo) "
            f"SELECT DISTINCT ON (pu.usuario_id) pu.usuario_id, {old_id}, pu.tipo "
            f"FROM iam.permiso_usuario pu WHERE pu.permiso_id IN {new_ids} "
            "ORDER BY pu.usuario_id, pu.tipo ON CONFLICT DO NOTHING"
        )
        op.execute(
            "DELETE FROM iam.permiso WHERE codigo IN "
            f"({_codes(rows)})"
        )
