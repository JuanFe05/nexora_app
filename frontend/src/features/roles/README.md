# Roles fijos

/configuracion/roles requiere identity.roles.view. La UI no crea ni elimina roles: son fijos.

El listado reutiliza PageHeader, DataTable y usePagedQuery, con búsqueda de servidor (300 ms), páginas de 10/25/50/100 y estados de carga, error con reintento y vacío. Columnas: Código, Nombre, Descripción, Estado, Permisos asignados, Usuarios asignados y Acciones. CountIndicator muestra conteos de permisos y usuarios con etiquetas accesibles; los permisos completos quedan en el tooltip. Cada consulta obtiene usuarios_asignados del backend.

El detalle reutiliza FormDialog y PermissionChecklist. Los campos requieren identity.roles.update. El código es de solo lectura; la descripción conserva el límite de 255 caracteres y su contador. Las asignaciones requieren identity.roles.assign_permissions e identity.permissions.view; sin autorización son de solo lectura. ADMINISTRADOR conserva la protección de estado y permisos.

El checklist se agrupa por módulo con Accordion, selección parcial, controles Seleccionar/Deseleccionar todos y Expandir/Contraer todos. Cada checkbox cambia solo ese permiso y conserva códigos fuera del catálogo. El catálogo completo se consulta en lotes de 100 mediante loadPermissionOptions. El guardado aplica únicamente diferencias autorizadas, conserva pasos completados ante fallos y permite reintento parcial. Los controles y el cierre se bloquean durante el guardado. El listado se consulta de nuevo después de cambios y al volver a montarse.

API y hooks de guardado existentes permanecen para sus consumidores; no hay una entrada de creación o eliminación desde la página. La autorización definitiva pertenece al backend.
