# Catálogo de permisos

/configuracion/permisos exige tanto el código de rol ADMINISTRADOR del principal como identity.permissions.view, en ruta y menú. RequireRole y RequirePermission se aplican conjuntamente; la ausencia del rol no se interpreta como autorización.

PermissionCatalogPage consulta el catálogo completo mediante loadPermissionOptions (lotes de 100, validación de catálogo incompleto), lo agrupa por módulo y busca por nombre, código o módulo. Carga y errores con reintento usan textos en español y primitivas Input, Button e InlineAlert. No se crean roles desde esta pantalla.

Los componentes anteriores de administración de permisos permanecen sin ruta para conservar sus consumidores y pruebas; la ruta pública del frontend usa ahora el catálogo agrupado.
