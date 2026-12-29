# Usuarios

Administración conectada a `/api/v1/users`. La ruta exige `identity.users.view`;
las acciones tienen permisos independientes. Ocultar controles es presentación: la API
aplica la autorización y las protecciones del último administrador.
No se cambia el guard, la sesión ni el cliente HTTP compartido desde este módulo.

## Estructura compartida

La página usa `space-y-6` y conserva `PageHeader` con `UsersIcon`, el título
«Administración de usuarios» y su descripción. La tarjeta `DataTable` muestra
únicamente el título «Usuarios», sin icono ni descripción secundaria, igual que
Roles y Permisos. Los iconos de controles y acciones se conservan. Columnas:
**Usuario**, **Nombre completo**, **Correo electrónico**, **Roles**, **Estado** y
**Acciones** (iconos con tooltip: Editar usuario, Gestionar accesos, Restablecer contraseña y Eliminar usuario). El nombre completo reúne las partes
no vacías y usa «—» si faltan todas. Los roles usan `Badge variant="brand"` de texto,
sin iconos, o «Sin roles»; el estado usa `StatusBadge` semántico.
Buscador, tamaños **10/25/50/100**, paginación y `ActionIconButton` son compartidos.

## Permisos y uso

Se consulta `useAuth().hasPermission` con las constantes compartidas `PERMISSIONS`.
Eliminar no concede consultar, crear, editar ni asignar roles.

| Acción o sección | Permiso necesario |
| --- | --- |
| **Gestionar accesos** | `identity.users.view` |
| Editar excepciones individuales | `identity.users.assign_permissions` **y** `identity.permissions.view` |
| **Nuevo usuario** | `identity.users.create` |
| Lápiz de edición | `identity.users.update` o `identity.users.deactivate` |
| Papelera | `identity.users.delete` |
| Datos personales en edición | `identity.users.update`; en otro caso, solo lectura |
| Estado en edición | `identity.users.deactivate`; en otro caso, control deshabilitado de solo lectura |
| Catálogo y asignación de roles | `identity.users.assign_roles` **y** `identity.roles.view` |

- Buscar consulta el servidor tras 300 ms; paginación y tamaño usan `X-Total-Count`.
- **Nuevo usuario** incluye el icono de suma decorativo; su nombre accesible no cambia.
- Crear y editar usan **FormDialog** (TailAdmin Dialog with Form), no el panel lateral.
  El diálogo de usuarios usa un ancho moderado (`sm:max-w-3xl`), con margen en móvil;
  los demás consumidores mantienen el ancho predeterminado de FormDialog.
  El cuerpo del formulario tiene scroll dentro de una altura limitada a la pantalla;
  el encabezado y el pie permanecen fuera del área desplazable. Cancelar, Escape y X
  cierran sin guardar; no cierran mientras hay una mutación pendiente.
- El formulario agrupa **Cuenta**, **Datos personales** y **Acceso**, con una columna en móvil y dos desde `md`. En edición no hay campos de contraseña ni Roles; estado sigue disponible solo en edición.
- **Nuevo usuario** solicita usuario, correo, primer nombre, primer apellido, contraseña y
  **Confirmar contraseña**. La confirmación es obligatoria, usa `autocomplete="new-password"`
  y debe coincidir exactamente, sin recortar espacios. Si difiere, se muestra
  «Las contraseñas no coinciden.» asociado al campo y se enfoca el primer error;
  no se envía ninguna mutación. La confirmación nunca forma parte del payload de API.
  La contraseña conserva su política
  (6–24 caracteres Unicode, sin recortar espacios, con al menos una letra, número y
  carácter especial de puntuación o símbolo). Los requisitos se actualizan en vivo con
  estados accesibles: gris y círculo neutral para pendientes, verde y check para cumplidos,
  rojo y cruz para incumplidos tras desenfocar la contraseña o intentar guardar.
  La ayuda breve es «Entre 6 y 24 caracteres.». Ambos campos reutilizan `PasswordInput`
  con botones «Mostrar/Ocultar contraseña» y «Mostrar/Ocultar confirmación de contraseña»;
  la visibilidad se reinicia al vaciar los controles. La coincidencia se indica en vivo al
  escribir cualquiera de las claves, sin duplicar el error final de confirmación.
  React solo guarda booleanos de cumplimiento y coincidencia. La contraseña
  permanece en el control y en la petición de creación. Ambos secretos son controles no
  controlados, se leen con FormData y se limpian al iniciar la petición (también si falla),
  al resetear y al cerrar/reabrir el diálogo; nunca se muestran en errores.
  La política única está en `src/lib/password-policy.ts`;
  el backend valida definitivamente y mantiene Argon2id.
  Crear no carga ni asigna roles; conserva los valores predeterminados del servidor. Los roles se gestionan exclusivamente desde **Accesos de usuario**.
- **Editar** envía un único PATCH mínimo con campos modificados y autorizados: cuenta y datos personales con `users.update`, estado con `users.deactivate`. No envía roles ni llama a asignación/revocación. Sin cambios no hay mutaciones.
- Los campos opcionales existentes no pueden vaciarse: PATCH rechaza null y cadenas vacías.
  Correo sigue el contrato real de texto no vacío, hasta 255 caracteres.
- El guardado **no es atómico**: ante un fallo el diálogo permanece abierto, indica el paso
  fallido y los pasos ya confirmados, y recarga la tabla. Reintentar no repite pasos confirmados.
  Ante pérdida de conexión puede haber un resultado incierto: comprobar la tabla y volver
  a abrir el diálogo antes de decidir un nuevo intento. Cancelar no revierte pasos aplicados.
- **Eliminar** exige ConfirmDialog e identifica al usuario. Cancelar no envía peticiones;
  éxito recarga el listado y ajusta la última página. Un conflicto conserva el diálogo.

Errores 403/404/409 muestran el `detail` del backend en InlineAlert; 401/red tienen mensajes seguros.
422 se asocia a campos mediante `loc`, sin mostrar `input`, `ctx` ni mensajes crudos
que puedan contener contraseñas. Las restricciones del cliente se muestran bajo el campo,
con `aria-invalid`, asociación de mensaje y foco en el primer error.

## Límites y verificación

API, validación, coordinación de mutaciones y presentación viven separadas dentro de
este módulo. Se consumen DataTable/usePagedQuery/pagedResult, FormDialog, ConfirmDialog,
InlineAlert y controles compartidos sin duplicarlos. El restablecimiento de contraseña usa su diálogo independiente.

Desde `frontend/`: `npx vitest run`, `npx tsc -b` y `npm run lint`.
Las pruebas de página simulan `useAuth` y los módulos de API, no la red. Cubren la matriz
independiente de permisos, cuerpos mínimos, aislamiento de roles, cierre/bloqueo del diálogo,
validaciones, confirmación sin filtración al payload, limpieza de secretos, secciones agrupadas,
guardado y confirmación de eliminación. Las de adaptadores comprueban el cliente HTTP compartido
y el catálogo paginado. Se verifica estructuralmente el scroll del formulario;
se requiere comprobación visual en navegador para ambos temas y pantallas móviles:
jsdom no demuestra apariencia, dimensiones reales ni conectividad.

## Accesos de usuario (S10)
El escudo **Gestionar accesos** abre un modal sobre la tabla sin navegación; el usuario es texto y no existe ruta de detalle. Las acciones tienen nombres accesibles, tooltips, estados hover/focus y área de 40 px. Editar y Eliminar conservan sus permisos y la confirmación de eliminación.
El modal centrado tiene encabezado, tres pestañas y pie fijo con cuerpo desplazable. Dialog controla foco, Escape y bloqueo del scroll del fondo. Cerrar, Cancelar o Escape con cambios pendientes pide **Descartar cambios**.

- **Roles**: tarjetas con descripción, icono, contador y búsqueda por nombre. Editar requiere users.assign_roles y roles.view.
- **Permisos efectivos**: vista previa local en vivo (solo roles activos + otorgados − revocados); el backend sigue siendo la autoridad. Accordion y tablas por módulo con cantidades reales, origen y estado, incluidos los denegados. Filtros por nombre/código, módulo y estado.
- **Excepciones**: bloques independientes de configuradas y catálogo; Otorgado success, Revocado error. Cada permiso del catálogo ofrece solo una acción contextual: otorgar, revocar mediante excepción o quitar excepción para restaurar la herencia. Filtros por nombre/código/módulo, módulo y estado efectivo. Toda modificación requiere confirmación. Sin users.assign_permissions y permissions.view es solo lectura.
- El encabezado muestra datos de la cuenta cargada y sus roles asignados; encabezado, pestañas y pie permanecen accesibles mientras se desplaza el panel. Las pestañas conservan búsquedas, filtros, expansión y cambios pendientes.

Usuario, roles, catálogo y excepciones cargan con estados/reintentos independientes. Cambiar pestaña no persiste. **Guardar cambios** envía solo diferencias por ids, secuencialmente, avanzando checkpoints después de cada éxito. Un fallo mantiene el borrador y muestra InlineAlert; reintentar no repite los pasos completados. Cancelar no revierte mutaciones ya aplicadas. Éxito notifica y recarga la tabla.
Iconos de `lucide-react` (Pencil, ShieldCheck, KeyRound, Trash2, TriangleAlert, Save).

## Ajustes S11
Las cuatro acciones comparten tamaño 40 px, icono 20 px, radio, borde de 1 px y fondo inicial sutil en ambos temas, con un único contenedor flex y gap-2. Usan transition-all duration-200 ease-in-out, hover:scale-105 y foco visible común; eliminar solo cambia colores.
La papelera solo abre ConfirmDialog (danger), con advertencia destacada, usuario y consecuencias permanentes. **Cancelar** no elimina; **Eliminar usuario** confirma una única petición, con bloqueo mientras está pendiente y conservación de los conflictos del backend.
Verificación: `npx vitest run src/features/users src/routes src/components/ui`, `npm exec -- tsc --noEmit --incremental false -p tsconfig.app.json`, `npm run lint`. Se requiere comprobación visual móvil y ambos temas; jsdom no verifica dimensiones reales.

## Estándar de botones (S12)

- Primario: `Button variant="default"` (implícito): Nuevo usuario/permiso/rol, Buscar/Consultar, Guardar y Confirmar no destructivo.
- Secundario: `outline`: Cancelar, Limpiar y acciones auxiliares.
- Terciario: `ghost`: acciones discretas; `link` para enlaces.
- Destructivo: `destructive`: Eliminar en confirmaciones; el icono de fila usa `ActionIconButton tone="danger"` y solo abre el diálogo.
- Usar tamaños de ui/button sin redefinir altura, tipografía o radio. El tamaño normal es h-10; sm/xs y lg son variantes para controles compactos y formularios amplios. Mantener parejas del footer del mismo tamaño.
- Acción principal de la cabecera de una tabla (Nuevo usuario/permiso/rol/vigencia): `size="lg"`, igual que el botón de acción de Validación JSON.
- `ActionIconButton` centraliza size-9, iconos size-5, foco y animación, sin fondo/borde permanente; default/security, danger y success solo cambian colores. Tooltip integrado; nombres accesibles conservados.

Auditoría: altas, formularios y confirmaciones IAM reutilizan las variantes correctas. Cuotas moderadoras usa lg tanto para Guardar como Cancelar (formulario amplio), pero Cancelar sobrescribía el color del foco de outline; se elimina esa sobrescritura. Las acciones de exportación/búsqueda de estadísticas son controles generales, no acciones por registro. No se encontraron otros iconos de acción por registro fuera de las cuatro tablas migradas.

## Estándar de página (referencia: Validación JSON)

- Raíz de cada página: `min-w-0 space-y-6`, encabezado con `PageHeader` (icono, título y descripción) y contenido en `Card` (`rounded-xl`).
- Estado vacío independiente: `EmptyCard` (`components/shared/empty-card.tsx`); en tablas, el `EmptyState` de `DataTable`.
- Avisos: `InlineAlert`; para una advertencia que no debe interrumpir al lector de pantalla, `variant="warning" role="status"`.
- Fondo oscuro de superficies flotantes: token `surface-dark` (`dark:bg-surface-dark`), sin colores hexadecimales en los componentes.
