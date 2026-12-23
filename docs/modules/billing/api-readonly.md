# API de Facturación

Las rutas están bajo el prefijo configurado de la API (por defecto, `/api/v1`).
Exigen un token Bearer y los permisos efectivos de IAM. Por defecto, solo el rol
`ADMINISTRADOR` recibe estos permisos; `facturacion.sync.manual` no habilita la lectura.

| Método y ruta | Permiso |
| --- | --- |
| `GET /billing/catalogs/{catalog}` | `facturacion.catalogos.ver` |
| `GET /billing/sync/runs` | `facturacion.sincronizacion.ver` |
| `GET /billing/sync/runs/{run_id}` | `facturacion.sincronizacion.ver` |
| `GET /billing/sync/schedule` | `facturacion.sincronizacion.ver` |
| `POST /billing/sync/runs` | `facturacion.sincronizacion.ejecutar` |

Catálogos: `admisiones`, `transacciones`, `empresas`, `pacientes`, `tipos-empresas`, `tipos-documentos`, `sexos` y
`estados-origen`. Un catálogo desconocido responde con 404. La búsqueda opcional
`q` busca coincidencias parciales sin distinguir mayúsculas en el nombre o NIT
de la empresa, o en el número de documento, nombres o apellidos del paciente.
En `admisiones` y `transacciones` busca además en el número de admisión o de transacción
y en el número de factura. En los demás catálogos se ignora.

`admisiones` y `transacciones` aceptan filtros opcionales y combinables; solo se aplican los
enviados: `fecha_inicial` y/o `fecha_final` (`YYYY-MM-DD`, inclusivas, días calendario de
America/Bogota; usan `fecha_admision` / `fecha_transaccion`), `numero` (número de admisión o
de transacción, coincidencia parcial) y `estado_origen` / `estado_gestion` (UUID repetibles:
OR dentro de cada lista, AND entre filtros). Un formato inválido o una final anterior a la
inicial responden 422. Los demás catálogos ignoran estos parámetros. El total (`total`) cuenta
solo los registros que cumplen los filtros. La exportación acepta los mismos filtros.

`admisiones` y `transacciones` devuelven el registro con la empresa, el documento y el
nombre completo del paciente, el estado de origen y el estado de gestión (nombres, no
identificadores). Los valores monetarios son números JSON (entero si no tienen decimales).
Se ordenan de la más reciente a la más antigua (`fecha_admision` / `fecha_transaccion`).

Las listas de catálogos y de historial usan `limit` (1–200; por defecto 50) y `offset` (mínimo 0; por
defecto 0) y devuelven `{ "items": [], "total": 0, "limit": 50, "offset": 0 }` para
una consulta sin resultados con los parámetros por defecto. `total` cuenta todos
los resultados del filtro antes de paginar. Las fechas se devuelven en ISO 8601.

Las empresas se ordenan por nombre, los pacientes por primer apellido, primer nombre y
número de documento, y los demás catálogos por descripción o nombre. Todos desempatan por ID.

## Sincronización

- **Historial:** `GET /billing/sync/runs` ordena por `solicitada_en` descendente y
  luego por `id`. Cada ejecución incluye el alcance (`consulta`), el tipo (`MANUAL`
  o `AUTOMATICA`), el estado (`PENDING`, `RUNNING`, `SUCCESS`, `PARTIAL` o `FAILED`),
  las fechas de la ventana, de solicitud e inicio/fin de ejecución, los contadores y
  `mensaje_error`. `iniciada_en` es nulo hasta que comience la ejecución.
- **Detalle:** `GET /billing/sync/runs/{run_id}` devuelve la ejecución más `detalle`,
  con los resultados y errores por entidad ordenados por `orden`. Devuelve 404 si el
  UUID no existe, o 422 si no es un UUID válido.
- **Solicitud manual:** `POST /billing/sync/runs` requiere
  `facturacion.sincronizacion.ejecutar`; ni `facturacion.sync.manual` ni
  `facturacion.sincronizacion.ver` lo sustituyen. Ejemplo de cuerpo:

  ```json
  {"alcance":"ADMISIONES","fecha_inicial":"2026-04-11","fecha_final":"2026-04-11"}
  ```

  `alcance` admite `COMPLETA`, `ADMISIONES` o `TRANSACCIONES`. Ambas fechas son
  obligatorias, en formato `AAAA-MM-DD`, y la final no puede preceder a la inicial.
  No se admiten campos adicionales. Un cuerpo inválido devuelve 422. La respuesta
  202 contiene la ejecución `PENDING` de tipo `MANUAL`. Si ya hay una ejecución
  `PENDING` o `RUNNING`, devuelve 409 con
  `{"detail":"Ya hay una sincronización en curso o pendiente"}`.
- **Programación:** `GET /billing/sync/schedule` informa `estado`, `frecuencia`
  (`DIARIA`), `hora_programada` (por defecto `06:00`), `zona_horaria` (por defecto
  `America/Bogota`), `proxima_ejecucion` (ISO 8601 con desplazamiento), `ultimo_latido`
  (fecha/hora o nulo), `tipo_sincronizacion` (`INICIAL`, `INCREMENTAL` o `RECONCILIACION`),
  `estrategia_deteccion`, `cambio_tracking_disponible`, `intervalo_reconciliacion_horas`,
  `ultima_ejecucion_exitosa`, `ultima_reconciliacion_completa` y `ultimo_resultado`
  (nuevos, modificados, sin cambios, eliminados y errores). Ver `sincronizacion.md`.
  El estado es `ACTIVA` solo si la
  sincronización automática está habilitada en la configuración y en el worker y
  el último latido no supera el mayor de 30 s y tres intervalos de sondeo;
  en los demás casos es `INACTIVA`.

FastAPI solo consulta PostgreSQL y registra solicitudes manuales; el worker
independiente ejecuta la sincronización. Ninguna de estas rutas conecta a SQL Server.
