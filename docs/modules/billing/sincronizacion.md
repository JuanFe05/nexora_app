# Sincronización de facturación (manual y automática)

Estado: implementada en la rama `feature/billing-context`. Complementa `mer-fase-1.md` y `api-readonly.md`.

## Arquitectura

```
UI (Facturación › Sincronización de Datos)
   │ POST /billing/sync/runs  (crea ejecución PENDING, 202)
   ▼
FastAPI ── solo valida y registra; nunca ejecuta la sincronización ni abre SQL Server
   │
PostgreSQL  billing.ejecuciones_sincronizacion (+ _detalle, sincronizacion_worker_estado)
   ▲                                  │ claim atómico (FOR UPDATE SKIP LOCKED)
   │                                  ▼
Worker independiente (`python -m nexora.billing.worker`)
   ├─ APScheduler: cron diario 06:00 America/Bogota (sin job store)
   ├─ Poller cada NEXORA_SYNC_POLL_INTERVAL_SECONDS: latido + toma ejecuciones PENDING
   └─ SyncRunExecutor ── lee SQL Server (solo lectura) ── upsert en PostgreSQL
```

El worker funciona aunque FastAPI no reciba solicitudes. SQL Server solo se consulta desde el worker.

## Consultas fuente

Las consultas están empaquetadas en `backend/src/nexora/billing/infrastructure/sync/queries.py`.
Las fechas se pasan como parámetros enlazados; no se cargan los SQL de `data_ips/`.

| Consulta | Campo de fecha que realmente filtra |
|---|---|
| Admisiones | `tbAdmisiones.fcha_admsn` |
| Transacciones | `tbTransacciones.fcha_dcto` (y `tpo_dcto = 'T'`) |

## Entidades y orden

Catálogos, empresas y pacientes **se derivan de las filas** de las dos consultas (no existen consultas propias):

| Orden | Entidad | Llave de origen (`id_origen`, el `unco` de SQL Server) |
|---|---|---|
| 1 | tipos_empresas | `unco_tpo_emprsa` |
| 2 | tipos_documentos | `unco_tpo_dcmnto` (con `cdgo_tpo_dcmnto` y `dscrpcn_tpo_dcmnto`) |
| 3 | sexos | `unco_sxo` (con `cdgo_sexo` y `dscrpcn_sexo`) |
| 4 | estados_origen | `unco_estdo_rgstro` (con `cod_estdo_*` y `estdo_*`) |
| 5 | empresas | `unco_emprsa` |
| 6 | pacientes | `unco_afldo` (afiliado) |
| 7 | admisiones | `unco` |
| 8 | transacciones | `unco` |

**Resolución de relaciones.** Las claves foráneas guardan siempre los UUID internos de PostgreSQL. El `unco` de
SQL Server solo se guarda en `id_origen` de cada tabla y se usa para buscar el UUID: pacientes → `id_tipo_documento`
(`unco_tpo_dcmnto`) y `id_sexo` (`unco_sxo`); admisiones y transacciones → `id_empresa` (`unco_emprsa`),
`id_paciente` (`unco_afldo`) y `id_estado_origen` (`unco_estdo_rgstro`). Si un identificador no se resuelve (o el
catálogo no pudo crearse por no traer código) la fila se rechaza como `con_error`, se registra el motivo y la
relación no se asigna. `unco_sxo` y `unco_estdo_rgstro` nulos dejan la relación vacía (las FK son opcionales).

**Filas anteriores sin `id_origen`.** Si una sincronización previa creó un tipo de documento, sexo, estado o
paciente sin `id_origen`, la fila se *adopta*: se completa su `id_origen` buscándola por su clave natural (código o
tipo+número de documento) y conserva su UUID. No se crean duplicados. Un documento que ya pertenece a otro afiliado se
reporta como error de la fila (`numero_documento`), no como fallo de la entidad.

Alcances: **COMPLETA** (1-8), **ADMISIONES** (1-7), **TRANSACCIONES** (1-6 y 8). `estados_gestion` nunca se sincroniza.
Los pacientes de transacciones solo se insertan si no existen; no sobrescriben datos provenientes de admisiones.
Limitación conocida: solo se sincronizan los valores presentes en el periodo.

## Modos automáticos y reconciliación

La programación resuelve el modo por entidad, sin un solapamiento fijo:

| Modo | Cuándo | Rango |
|---|---|---|
| `INICIAL` | No existe checkpoint | Desde `NEXORA_SYNC_HISTORY_START_DATE` hasta hoy |
| `RECONCILIACION` | Venció el intervalo o hay un ciclo interrumpido | Histórico completo, reanudando desde el cursor pendiente |
| `INCREMENTAL` | Hay checkpoint y no vence la reconciliación | Desde `cubierta_hasta` hasta hoy |

El histórico se divide en meses calendario, en orden ascendente. Cada tramo lee SQL Server, deriva entidades,
compara `hash_origen` y hace upsert en lotes de 500 filas: nuevas se insertan, modificadas se actualizan y sin
cambios se omiten. Los datos y el cursor se confirman en **la misma transacción**. Una interrupción se reanuda
sin avanzar sobre un tramo no confirmado; los reintentos son idempotentes por `id_origen` y hash.
`ultima_exitosa_en` solo avanza al completar toda la ejecución; `cubierta_hasta`, al confirmar el último tramo.
El ciclo completo registra su fecha de inicio y limpia el cursor. Las ejecuciones manuales conservan el rango
exacto solicitado y nunca modifican el cursor del checkpoint.

**Latencia y costo:** con el intervalo de 24 horas, la reconciliación diaria detecta cambios en registros antiguos
con una latencia objetivo de **1 día**, incluidos cambios posteriores a la lectura de su tramo. Esto requiere
lecturas diarias de todo el histórico de SQL Server. Aumentar `NEXORA_SYNC_RECONCILIATION_INTERVAL_HOURS` reduce
ese costo, pero aumenta la latencia; el modo incremental no detecta por sí solo cambios fuera de su rango.

El día es un **objetivo en operación sana**, no una cota garantizada: una ejecución automática fallida ocupa su
fecha programada (no se reintenta el mismo día) y una reconciliación muy larga o interrumpida repetidamente puede
tardar más de un día en completar el ciclo; el cursor permite retomarla donde quedó.

### Limitación de la fuente (S5)

Las consultas no exponen una columna de modificación: `fcha_admsn` y `fcha_dcto` son fechas del documento,
no fechas de cambio. La conexión de solo lectura no puede habilitar ni usar Change Tracking/CDC para extraer
cambios. El sondeo de capacidad es **solo informativo** (`cambio_tracking_disponible`); errores o permisos
insuficientes se consideran no disponible. Aunque el sondeo indique disponibilidad, no cambia la extracción:
la estrategia efectiva es siempre **`RECONCILIACION_HASH`**, no Change Tracking.

### Eliminaciones en origen

Solo admisiones y transacciones se marcan con `eliminado_origen_en` (borrado lógico), nunca se borran físicamente.
Tras leer un tramo **completo**, se marcan las filas del rango ausentes del conjunto de `id_origen` obtenido.
Un tramo vacío **no marca eliminaciones** y registra una advertencia; las filas con errores individuales siguen
contando como presentes. Si una fila reaparece o cambia de fecha, su upsert limpia la marca.
Esto aplica a ejecuciones automáticas y manuales, solo dentro del rango solicitado. Las consultas de otros
módulos no cambian ni filtran automáticamente estas marcas.

**Estado transitorio conocido:** si la fecha de una fila cambia en el origen a un mes que la misma ejecución ya
leyó, esa fila no aparece en su mes anterior y puede quedar marcada como eliminada hasta la siguiente
reconciliación completa, que la encuentra en su mes nuevo, actualiza su fecha y limpia la marca. Converge en un
ciclo (cubierto por `test_date_moved_after_its_month_was_read_converges_next_run`).

## Reglas de ejecución

- **Una sola ejecución activa:** índice único parcial en PostgreSQL sobre PENDING/RUNNING (la API responde 409) más un
  bloqueo consultivo (`pg_try_advisory_lock`) durante la ejecución.
- **Ejecución automática idempotente por día:** índice único parcial sobre `fecha_programada` para `AUTOMATICA`.
- **Reinicio del worker:** el cron es *stateless* y se reconstruye desde la configuración; si el worker arranca después de
  las 06:00 y no existe la ejecución automática de hoy, la ejecuta (recuperación). Las ejecuciones `RUNNING` encontradas al
  arrancar se marcan `FAILED` («Interrumpida por reinicio del worker»). **Operar una sola réplica.**
- **Transacciones:** datos, marcas de eliminación y checkpoint se confirman por tramo mensual.
- **Errores:** una entidad fallida queda `FAILED`, sus dependientes `SKIPPED`; la ejecución nunca queda `SUCCESS` si
  alguna entidad no terminó bien. Estado final: `SUCCESS` (todas OK), `PARTIAL` (alguna OK y alguna con error),
  `FAILED` (ninguna OK).
- **Datos de NEXORA:** el upsert solo escribe columnas de origen; `id_estado_gestion` (default `PENDIENTE` en inserciones),
  `fecha_entrega_soportes`, `id_usuario_envia` y las devoluciones no se tocan; las ausencias solo generan las marcas lógicas descritas arriba.

## Configuración (variables de entorno)

| Variable | Defecto | Uso |
|---|---|---|
| `NEXORA_SYNC_AUTO_ENABLED` | `true` | Habilita la ejecución automática |
| `NEXORA_SYNC_SCHEDULE_HOUR` / `_MINUTE` | `6` / `0` | Hora programada (zona `NEXORA_SYNC_TIMEZONE`) |
| `NEXORA_SYNC_TIMEZONE` | `America/Bogota` | Zona horaria del cron |
| `NEXORA_SYNC_HISTORY_START_DATE` | `2000-01-01` | Inicio del histórico reconciliado |
| `NEXORA_SYNC_RECONCILIATION_INTERVAL_HOURS` | `24` | Intervalo de reconciliación completa (1–720 horas) |
| `NEXORA_SYNC_POLL_INTERVAL_SECONDS` | `5` | Sondeo de ejecuciones pendientes y latido |

Las plantillas de entorno de desarrollo y producción deben reflejar las dos nuevas variables y sus valores
predeterminados; su actualización corresponde al responsable de despliegue. La variable anterior de solapamiento,
si queda en un entorno existente, se ignora.

Las credenciales de SQL Server (`NEXORA_MSSQL_*`) se leen del entorno y no se escriben en el código.

## Operación

- `billing-worker` está definido en `docker-compose.yml`; operar una sola réplica.
- La tarjeta «Programación automática» muestra el próximo modo, estrategia, última ejecución exitosa y próxima
  ejecución, junto con Nuevos / Modificados / Sin cambios / Eliminados / Errores del último resultado exitoso.
  El historial y el detalle conservan las métricas existentes y añaden Eliminados.
- Salud: `python -m nexora.billing.worker --healthcheck` (éxito si el latido es reciente).
- Permisos: `facturacion.sincronizacion.ver` (consultar) y `facturacion.sincronizacion.ejecutar` (solicitar manual);
  ambos solo para `ADMINISTRADOR` por defecto.
