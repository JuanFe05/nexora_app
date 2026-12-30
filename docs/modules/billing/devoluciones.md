# Devoluciones (Operaciones → Devoluciones)

Módulo único dentro del contexto `billing`. La vista y las acciones dependen de los permisos del
usuario; el backend repite todas las validaciones.

## Roles y permisos

| Permiso | Quién | Qué permite |
|---|---|---|
| `facturacion.devoluciones.crear` | Auxiliar de facturación (`AUX_FACTURACION`) | Consultar registros, crear devoluciones, revisar, aceptar, registrar nueva devolución, ver historial. |
| `facturacion.devoluciones.gestionar` | Autorización explícita | Ver todas las devoluciones, listas, contadores y detalles; no concede acciones de escritura. |
| `facturacion.devoluciones.preauditar` | Revisor | Consultar devoluciones creadas e historial; las acciones requieren sus permisos específicos. |
| `facturacion.devoluciones.reasignar` | Administradores o autorización explícita | Consultar asesores elegibles y reasignar devoluciones editables (requiere también crear para editar). |
| `facturacion.devoluciones.corregir` | Asesores (`COOR_ASESORES`, `AUX_ASESORES`) | Ver solo las devoluciones asignadas, reemplazar los soportes devueltos y reenviarlos. |
| `facturacion.devoluciones.trazabilidad` | `COOR_FACTURACION`, `AUX_FACTURACION`, `COOR_ASESORES`, administradores; **no** `AUX_ASESORES` | Ver la «Trazabilidad del proceso» (eventos) y el historial completo. Sin él, el detalle devuelve `eventos: []` y `GET /{id}/history` responde 403. |

Los usuarios sin el rol por defecto reciben el permiso como excepción individual (`permiso_usuario`).
El asesor nunca crea devoluciones, acepta correcciones ni modifica las observaciones originales.

### Alcance del coordinador de asesores (`COOR_ASESORES`)

Además de sus propias devoluciones (como responsable de los soportes enviados), consulta las
asignadas a usuarios con rol `AUX_ASESORES`:

- Ve **Devoluciones creadas** (pendientes de revisión y aprobadas abiertas) y **Resueltas** (aprobadas
  finalizadas) con contadores, detalle, historial, documentos y filtro por asesor limitados a ese alcance.
  **Mis devoluciones** muestra solo las asignadas a él.
- Con `facturacion.devoluciones.reasignar` puede cambiar el asesor de una devolución aprobada y abierta de
  su alcance (`PUT /billing/returns/{id}/assignee`).
- El nuevo asesor, en cualquier reasignación, debe poder corregir y tener rol `AUX_ASESORES` o
  `COOR_ASESORES`. El cambio
  queda en la trazabilidad; si sale de su alcance, deja de verla.
- Es solo lectura sobre las devoluciones ajenas: corregir y reenviar sigue reservado al asignado.
- **No ve** quién registró la devolución (detalle, tabla ni notificaciones) ni la trazabilidad o el
  historial, aunque su rol tenga `facturacion.devoluciones.trazabilidad`. Quien además tenga permisos de
  facturación (crear, preauditar o gestionar) conserva esa información.
- El alcance depende del rol, no de un permiso nuevo; los demás roles no cambian.

## Pestañas y consultas

Las vistas **Devoluciones creadas** e **Resueltas** requieren crear, preauditar o gestionar.
Crear, preauditar o gestionar permiten consultar las devoluciones de todos los auxiliares,
con listas, contadores y lecturas de detalle e historial. Mis devoluciones limita al creador
para usuarios de facturación; para asesores limita a los ciclos aprobados asignados.
El filtro creada_por (o created_by) se intersecta con la vista y nunca la amplía.
La vista por_revisar ya no existe; devuelve 422.
Corregir muestra **Mis devoluciones** y **Resueltas**, restringidas a aprobadas asignadas
al asesor (salvo la supervisión administrativa existente). Los permisos de asesor y auxiliar
se acumulan para acceder al detalle, sin ampliar las vistas del asesor.
Un revisor con crear puede registrar devoluciones, pero nunca editar, aprobar ni
cancelar sus propias creaciones: la separación se valida por identificador de usuario.
Gestionar no concede crear, editar, aprobar, cancelar ni reasignar; cada acción
conserva su permiso específico.
Cada panel conserva filtros borrador/aplicados, resultados y página al cambiar de pestaña.
Cada pestaña muestra una tarjeta **Filtros de consulta** y una tabla **Resultados**, con el mismo
formulario y cuadrícula adaptable de Informes → Facturas Detalladas. Los campos tienen etiquetas
visibles: Tipo de registro, Número de admisión o transacción, Estado, Fecha inicial y Fecha final;
Devoluciones creadas e Resueltas incluyen Empresa / EPS. Asesor responsable se muestra en Resueltas
y, para supervisores con ambos permisos, en Mis devoluciones y Resueltas. Consultar y Limpiar
pertenecen al formulario; **Crear devolución** aparece solo en el encabezado de Resultados de
Devoluciones creadas, junto a los controles globales de la tabla.
Consultar aplica los filtros; Limpiar los reinicia. Las tablas usan paginación global con 10
registros inicialmente y tamaños 10/25/50/100.

Los contadores reales provienen de `GET /billing/returns/counts` y se actualizan junto con las
listas tras crear, reenviar, aceptar o registrar una nueva devolución. Resueltas permite
filtrar por asesor (`GET /billing/returns/advisors`); quienes tienen ambos permisos también pueden
hacerlo en Mis devoluciones y Resueltas. El administrador consulta todos los responsables;
los asesores siguen restringidos a sus asignaciones. Resueltas consulta el detalle existente
para mostrar correcciones, autor del reenvío y resultado de revisión; el diálogo conserva
documentos, versiones y acceso al historial completo.

## Flujo

La devolución es **general**: pertenece a la admisión o transacción completa, no a soportes individuales.

1. El auxiliar consulta una admisión o transacción (`GET /billing/returns/lookup`). Solo se admiten
   registros con soportes enviados y sin una devolución en curso.
2. En el modal «Crear devolución» se consulta el registro, se eligen uno o varios motivos del catálogo
   (sin repetir) y se escribe la «Observación de la devolución» (obligatoria, sin texto en blanco). El
   botón «Crear devolución» lo cierra y abre el modal «Confirmación de devolución» con el resumen; nunca
   hay dos modales abiertos. «Volver» (también la X o Escape) reabre el borrador tal como estaba y la
   devolución se crea únicamente con «Confirmar devolución».
3. `POST /billing/returns` con `{tipo, id_registro, motivos[], observacion}` crea un único ciclo, asigna al
   asesor del último envío (`id_usuario_envia`), lo deja en `PENDIENTE` con revisión `PENDIENTE_REVISION`, sin avisar al asesor.
   FastAPI repite todas las validaciones (422 sin motivos, motivos repetidos o inválidos, observación vacía).
4. El asesor abre la devolución, revisa motivos, observación y los soportes actuales del registro, y
   reemplaza solo los que necesite (`POST /billing/returns/{id}/files?soporte=<TIPO>&nombre=<archivo>`,
   PDF crudo). Cada corrección se guarda junto al soporte original con nombre versionado
   (`HEV_<número>_v2.pdf`); nunca se sobrescribe. Reintentar un archivo ya almacenado no duplica.
   La ruta anterior por documento (`/documents/{doc}/file`) se mantiene para devoluciones históricas.
5. `/resend` exige al menos un documento corregido y reenvía solo los corregidos; el soporte vigente del
   registro apunta a la nueva versión (queda en el historial de envíos) y el auxiliar recibe una notificación.
6. El auxiliar acepta (`/accept`, estado final) o registra una nueva devolución general (`/new-return`
   con `{motivos[], observacion}`), que deja el ciclo actual `REEMPLAZADA` y abre el siguiente conservando el historial.

## Additional documents and detail fields

`POST /billing/returns/{id}/files?soporte=OTROS&nombre=extra.pdf&consecutivo=2`
accepts an independent additional document slot (1–3, default 1). Existing supports in that
slot keep an ORIGINAL snapshot and versioned CORRECCION files; an empty slot creates a
`faltante` document until resend. Retries with the same bytes are idempotent. Non-OTROS
supports only accept sequence 1. Invalid additional sequences return 422:
«Solo se permiten hasta tres documentos adicionales.» No record can exceed three OTROS.
Resend creates new supports with their document sequence and logs ENVIO; existing supports
are updated and log REEMPLAZO. Only corrected documents are sent; files are never overwritten.

Detail includes `estado_origen` (the current source catalog status, or null), `limite_bytes`
(the PDF validation upload limit), and `consecutivo` on documents and supports. Migration
`0021_billing_return_document_sequence` persists sequences with range and uniqueness constraints.
Permissions and editable statuses are unchanged.

## Carpeta Devoluciones (consulta de solo lectura)

Facturación mueve manualmente los PDF a `Devoluciones` dentro de la carpeta del registro.
Registrar una devolución no crea carpetas ni mueve o escribe archivos. El detalle reconstruye
`soportes_originales` con `disponible` y `ubicacion_actual`: primero consulta la ubicación registrada
y después el mismo nombre en Devoluciones. Los originales ausentes no ofrecen acciones Ver.
`documentos_devoluciones` contiene `nombre`, `tamano_bytes` y `ruta_relativa`; únicamente PDF
regulares visibles (máximo 500), sin rutas físicas del servidor. No requiere migración.
Si el almacenamiento no responde, el detalle sigue disponible (200), con
`almacenamiento_disponible: false`, una alerta y sin enlaces a documentos.

`GET /billing/returns/{id}/original-files/{support_id}` consulta un original disponible
con los mismos permisos del detalle, sin exigir permisos adicionales de envío de soportes.
`GET /billing/returns/{id}/folder-files/{name}` entrega un PDF inline solo si el nombre exacto
aparece en el listado actual de Devoluciones; rechaza separadores y traversal. Requiere crear,
corregir o preauditar; los asesores solo acceden a devoluciones aprobadas asignadas a ellos.
Un documento ausente o retirado después de la consulta devuelve 404.

## Edición

El auxiliar con `facturacion.devoluciones.crear` puede editar una devolución mediante
`PATCH /billing/returns/{id}` únicamente en `PENDIENTE` o `EN_GESTION`. Puede cambiar los motivos
(activos, sin duplicados) y la observación (obligatoria, hasta 2000 caracteres). Reasignar exige además
`facturacion.devoluciones.reasignar`; `GET /billing/returns/assignable-advisors` consulta usuarios
activos con permiso efectivo de corregir. Todos los campos son opcionales, pero debe existir un cambio
real; se rechazan campos desconocidos. El detalle expone `id_asignado`, `puede_editar` y `puede_reasignar`.

La edición conserva identificador, ciclo, estado, soportes y versiones. Registra un único evento
`EDITADA` con valores anteriores y nuevos; las observaciones del evento se limitan a 500 caracteres
cada una (el valor almacenado no se recorta). Cambiar motivos u observación notifica al asesor actual
(`DEVOLUCION_EDITADA`); reasignar notifica al nuevo y al anterior (`DEVOLUCION_REASIGNADA`).
La misma transacción publica `return.updated` para creador, asesor actual, anterior y alcance
`AUXILIAR`, `return.assigned` para el nuevo asesor y `notification.created` por cada aviso.

## Estados

`PENDIENTE` → `EN_GESTION` (inicio de gestión o primera corrección) → `REENVIADA` → `ACEPTADA`. Estados terminales: `ACEPTADA`, `REEMPLAZADA` (nueva devolución) y `CANCELADA` (preauditoría); no existe el estado `CERRADA` ni el endpoint `/close`. Son propios de la
devolución: no modifican el estado de gestión del registro ni los estados de origen de SQL Server.

## Persistencia (migraciones `0016_billing_returns` y `0018_billing_general_returns`)

`devoluciones` (un ciclo por registro, enlazado al anterior), `devoluciones_documentos`,
`devoluciones_motivos` (motivos generales de cada ciclo, únicos por devolución; la migración 0018 conserva y
migra el histórico por documento), `devoluciones_versiones` (original y correcciones, nunca se eliminan), `devoluciones_eventos` (trazabilidad)
y `notificaciones` (avisos internos por usuario). Sin FK física hacia `iam.usuario` (otro contexto).

## Notificaciones

`GET /notifications`, `POST /notifications/{id}/read` y `POST /notifications/read-all`. El frontend muestra
una campana en el encabezado solo a los usuarios que participan del proceso; cada aviso enlaza a
`/operaciones/devoluciones?detalle=<id>`.

## Tiempo real

### Conexión y recuperación

`GET /api/v1/events/stream` requiere `Authorization: Bearer <token>` y devuelve
`Content-Type: text/event-stream`, `Cache-Control: no-cache` y `X-Accel-Buffering: no`.
El cliente utiliza lectura incremental mediante `fetch`, no `EventSource`, para enviar el
encabezado de autorización. La primera trama no tiene identificador:

```text
event: ready
data: {}

```

Después se envía una trama por evento persistido:

```text
id: <bigint>
event: <tipo>
data: <JSON>

```

Cada trama termina en una línea en blanco. Mientras no haya eventos, el servidor envía el
comentario `: ping\n\n` cada **15 segundos**. Al reconectar, el cliente puede enviar
`Last-Event-ID: <id>` o `?after=<id>`; el encabezado tiene prioridad. Se recuperan hasta **200**
eventos visibles con identificador mayor, del más antiguo al más reciente. Sin cursor no se
reproducen eventos anteriores. La suscripción se registra antes de la recuperación y se descartan
duplicados por identificador. Cada conexión tiene una cola limitada; si se satura, debe reconectar
con su último identificador procesado.

Los eventos invalidan los datos de las vistas: el frontend vuelve a consultar listas, contadores,
detalles y notificaciones afectados. La resincronización al conectar/reconectar y el sondeo periódico
de respaldo siguen siendo necesarios si se interrumpe el flujo o el historial supera la ventana de
recuperación; SSE no sustituye las consultas HTTP como fuente del estado actual.

### Eventos y destinatarios

`AUXILIAR` significa todo usuario conectado con el permiso
`facturacion.devoluciones.crear`, incluidos los administradores con supervisión. Un asesor no
recibe eventos destinados a otro usuario ni eventos de ese alcance si no tiene dicho permiso.

| Operación | Eventos y destinatarios |
|---|---|
| Crear pendiente de revisión | Revisores distintos al creador: `notification.created`. Alcance `AUXILIAR`: `return.created`. No avisa al asesor. |
| Aprobar devolución | Asesor asignado: `notification.created`, `return.created`, `return.assigned`. Alcance `AUXILIAR`: `return.created`. |
| Cancelar devolución | Creador: `notification.created`, `return.updated`. Alcance `AUXILIAR`: `return.updated`. |
| Primera corrección (`PENDIENTE` → `EN_GESTION`) | Creador, asesor y alcance `AUXILIAR`: `return.updated`. No crea otra notificación. |
| Reenviar | Creador: `notification.created`, `return.resent`. Asesor y alcance `AUXILIAR`: `return.resent`. |
| Aceptar | Asesor: `notification.created`, `return.accepted`. Creador y alcance `AUXILIAR`: `return.accepted`. |
| Nueva devolución tras revisión | Ciclo nuevo: asesor recibe `notification.created` y `return.created`; creador y alcance `AUXILIAR` reciben `return.created`. Ciclo anterior: asesor y alcance `AUXILIAR` reciben `return.replaced`. |
| Marcar aviso como leído o todos como leídos | Solo ese usuario: `notification.read`, para sincronizar sus demás sesiones. |

El JSON de todos los eventos contiene `tipo`, `id_devolucion`, `ciclo`, `tipo_registro`
(`ADMISION`, `TRANSACCION` o `null`), `numero`, `estado` e `id_notificacion`; los campos no
aplicables son `null`. `notification.read` añade `ids` (avisos afectados) y `todas` (booleano).
Los eventos solo transportan identificadores y datos mínimos: **nunca nombres de pacientes**.

### Persistencia y operación

La migración `0019_billing_realtime_events` crea `billing.eventos_tiempo_real` y añade
`billing.notificaciones.datos` (`JSONB`, nullable). La devolución, la notificación y las filas del
outbox se escriben en la **misma transacción**. `pg_notify('nexora_events', ...)` se ejecuta en esa
transacción: PostgreSQL entrega el aviso únicamente al confirmar (`COMMIT`); un rollback no publica
la operación. La creación concurrente del mismo registro conserva una sola devolución, una sola
notificación y un solo conjunto de eventos; la segunda petición obtiene `409`.

Cada worker de la API mantiene un listener PostgreSQL independiente (`LISTEN nexora_events`), con
reconexión y recuperación desde el último identificador entregado. El aviso de PostgreSQL solo
despierta al broker: la tabla es la fuente de verdad para distribuir eventos entre workers, no un
bus exclusivamente en memoria. Las filas de más de **7 días** se eliminan oportunísticamente al
insertar eventos, como máximo una vez por hora por proceso.

`GET /api/v1/notifications` conserva sus campos y añade `datos`, con
`{tipo_registro, numero, paciente, empresa, creada_por, id_devolucion, ciclo}` para los avisos de
creación, reenvío, aceptación y nuevo ciclo. `creada_por` es el nombre visible del creador de la
devolución. Los avisos históricos pueden tener `datos: null`; estos datos enriquecidos se consultan
por la API autenticada, no se incluyen en el flujo SSE. El mensaje de creación es:

- Título: **Nueva devolución asignada**.
- Mensaje: **Se ha registrado una devolución para la admisión <número>.** o
  **Se ha registrado una devolución para la transacción <número>.**

El proxy **no debe almacenar en búfer el flujo**: se envía `X-Accel-Buffering: no`, y el tiempo de
espera de lectura de nginx debe ser mayor de **15 segundos** para permitir los latidos. Este cambio
no modifica la configuración de nginx.

## Retiro de tablas heredadas (0020)

La migración `0020_billing_drop_legacy_returns` elimina `billing.devoluciones_admisiones`
y `billing.devoluciones_transacciones`, reemplazadas por `billing.devoluciones*` (0016/0018).
Aborta si alguna contiene filas e informa tabla y cantidad; no elimina datos silenciosamente.
El downgrade recrea las dos tablas vacías, sin restaurar datos. Los catálogos
`estados_devoluciones` y `motivos_devoluciones` se conservan para Catálogos y el modelo vigente.

## Preauditoría

El registro queda en `PENDIENTE_REVISION` y notifica a los usuarios con permiso efectivo
`facturacion.devoluciones.preauditar`, excepto al creador. Las pendientes se consultan
en Devoluciones creadas, con filtro `creada_por` (o `created_by`).
El creador nunca revisa su propia devolución ni modifica después sus motivos u observación.

- `PATCH /billing/returns/{id}/review`: permiso `facturacion.devoluciones.editar`;
  motivos y observación, sin reasignación; auditoría con valores anteriores y nuevos.
- `POST /billing/returns/{id}/approve`: permiso `facturacion.devoluciones.aprobar`;
  revalida elegibilidad y cambia a `APROBADA`. Solo entonces se notifica al asesor y
  el estado mostrado pasa a Devuelto (sin modificar el estado almacenado).
- `POST /billing/returns/{id}/cancel`: permiso `facturacion.devoluciones.cancelar`.

Cancelar requiere `{observacion}` no vacía, registra `CANCELADA`, notifica al creador
y conserva historial sin contactar al asesor. Requiere un revisor distinto al creador.
La nota de Cancelar
se conserva en el evento de auditoría y en la notificación al creador, no en la devolución.
La migración 0024 elimina las tres columnas de metadatos y su CHECK de coherencia;
conserva el estado de revisión, su CHECK de valores permitidos y su índice. Su downgrade
restaura solo el esquema: usa creador y fecha de creación para los ciclos no pendientes,
no recupera los datos reales eliminados. Los eventos conservan acción, actor, fecha y nota.
Los asesores solo pueden consultar y corregir ciclos aprobados asignados a su usuario.

La migración 0025 convierte los estados históricos `NO_PROCEDE` a `CANCELADA` sin
reescribir los eventos de auditoría. El CHECK admite únicamente `PENDIENTE_REVISION`,
`APROBADA` y `CANCELADA`. El permiso de No procede desaparece del catálogo, roles y
excepciones individuales. Su downgrade restaura el permiso y el CHECK más amplio,
pero no recupera asignaciones eliminadas ni los estados anteriores.


## Inicio de gestión y resoluciones

`POST /api/v1/billing/returns/{id}/start-management` requiere
`facturacion.devoluciones.corregir` y ser el asesor asignado de un ciclo aprobado.
Al abrir la gestión cambia PENDIENTE a EN_GESTION, registra EN_GESTION y publica
return.updated para creador, responsable y alcance AUXILIAR. Devuelve 200 con
`{id, estado}`; repetir en EN_GESTION no crea eventos. Otros estados aprobados
devuelven 409; los ciclos no aprobados o ajenos devuelven 404.

Resueltas conserva la clave API `gestionadas`: ciclos aprobados REENVIADA,
ACEPTADA o REEMPLAZADA, más CANCELADA solo para usuarios con capacidad auxiliar.
Los asesores nunca ven ciclos cancelados. La vista `historial` se eliminó
(422); no aparece en contadores. Los diálogos y rutas /history permanecen.

Cancelar deja revisión CANCELADA y estado CANCELADA; el Radicador muestra
**Entregado**. La migración 0030 elimina `CERRADA`: las filas históricas pasan a CANCELADA (canceladas), REEMPLAZADA (resultado NUEVA_DEVOLUCION) o ACEPTADA (resto), sin modificar eventos ni notificaciones.
