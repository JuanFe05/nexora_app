# Devoluciones (Operaciones → Devoluciones)

Módulo único dentro del contexto `billing`. La vista y las acciones dependen de los permisos del
usuario; el backend repite todas las validaciones.

## Roles y permisos

| Permiso | Quién | Qué permite |
|---|---|---|
| `facturacion.devoluciones.crear` | Auxiliar de facturación (`AUX_FACTURACION`) | Consultar registros, crear devoluciones, revisar, aceptar, registrar nueva devolución, cerrar, ver historial. |
| `facturacion.devoluciones.corregir` | Asesores (`COOR_ASESORES`, `AUX_ASESORES`) | Ver solo las devoluciones asignadas, reemplazar los soportes devueltos y reenviarlos. |

Los usuarios sin el rol por defecto reciben el permiso como excepción individual (`permiso_usuario`).
El asesor nunca crea devoluciones, acepta correcciones ni modifica las observaciones originales.

## Pestañas y consultas

La pantalla utiliza pestañas de línea: el permiso crear muestra **Devoluciones creadas** y
**Historial**; corregir muestra **Mis devoluciones** y **Gestionadas**; ambos muestran las cuatro.
Cada panel conserva filtros borrador/aplicados, resultados y página al cambiar de pestaña.
Cada pestaña muestra una tarjeta **Filtros de consulta** y una tabla **Resultados**, con el mismo
formulario y cuadrícula adaptable de Informes → Facturas Detalladas. Los campos tienen etiquetas
visibles: Tipo de registro, Número de admisión o transacción, Estado, Fecha inicial y Fecha final;
Devoluciones creadas e Historial incluyen Empresa / EPS. Asesor responsable se muestra en Historial
y, para supervisores con ambos permisos, en Mis devoluciones y Gestionadas. Consultar y Limpiar
pertenecen al formulario; **Crear devolución** aparece solo en el encabezado de Resultados de
Devoluciones creadas, junto a los controles globales de la tabla.
Consultar aplica los filtros; Limpiar los reinicia. Las tablas usan paginación global con 10
registros inicialmente y tamaños 10/25/50/100.

Los contadores reales provienen de `GET /billing/returns/counts` y se actualizan junto con las
listas tras crear, reenviar, aceptar, cerrar o registrar una nueva devolución. Historial permite
filtrar por asesor (`GET /billing/returns/advisors`); quienes tienen ambos permisos también pueden
hacerlo en Mis devoluciones y Gestionadas. El administrador consulta todos los responsables;
los asesores siguen restringidos a sus asignaciones. Gestionadas consulta el detalle existente
para mostrar correcciones, autor del reenvío y resultado de revisión; el diálogo conserva
documentos, versiones y acceso al historial completo.

## Flujo

1. El auxiliar consulta una admisión o transacción (`GET /billing/returns/lookup`). Solo se admiten
   registros con soportes enviados y sin una devolución en curso.
2. Selecciona soportes individuales; cada uno exige observación (motivo del catálogo opcional) y se
   exige un motivo general. Un soporte obligatorio nunca adjuntado se reporta solo con observación.
3. `POST /billing/returns` crea el ciclo, asigna al asesor que hizo el envío original (`id_usuario_envia`)
   y le genera una notificación.
4. El asesor carga la corrección de cada documento devuelto
   (`POST /billing/returns/{id}/documents/{doc}/file`, PDF crudo) y llama a `.../resend`. Las correcciones
   se guardan junto al soporte original con un nombre versionado (`HEV_<número>_v2.pdf`); nunca se
   sobrescribe una versión anterior. Reintentar un archivo ya almacenado no duplica.
5. Al reenviar, el soporte vigente del registro apunta a la nueva versión (se registra en el historial de
   envíos) y el auxiliar recibe una notificación.
6. El auxiliar acepta (`/accept`, luego `/close`) o registra una nueva devolución (`/new-return`), que
   cierra el ciclo actual y abre el siguiente con los documentos rechazados.

## Estados

`PENDIENTE` → `EN_GESTION` (primera corrección) → `REENVIADA` → `ACEPTADA` → `CERRADA`. Son propios de la
devolución: no modifican el estado de gestión del registro ni los estados de origen de SQL Server.

## Persistencia (migración `0016_billing_returns`)

`devoluciones` (un ciclo por registro, enlazado al anterior), `devoluciones_documentos`,
`devoluciones_versiones` (original y correcciones, nunca se eliminan), `devoluciones_eventos` (trazabilidad)
y `notificaciones` (avisos internos por usuario). Sin FK física hacia `iam.usuario` (otro contexto).

## Notificaciones

`GET /notifications`, `POST /notifications/{id}/read` y `POST /notifications/read-all`. El frontend muestra
una campana en el encabezado solo a los usuarios que participan del proceso; cada aviso enlaza a
`/operaciones/devoluciones?detalle=<id>`.
