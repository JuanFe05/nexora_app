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
Worker independiente (`python -m nexora.billing.worker`, servicio `billing-worker`)
   ├─ APScheduler: cron diario 06:00 America/Bogota (sin job store)
   ├─ Poller cada NEXORA_SYNC_POLL_INTERVAL_SECONDS: latido + toma ejecuciones PENDING
   └─ SyncRunExecutor ── lee SQL Server (solo lectura) ── upsert en PostgreSQL
```

El worker funciona aunque FastAPI no reciba solicitudes. SQL Server solo se consulta desde el worker.

## Consultas fuente

Se usan los archivos de `data_ips/` sin copiarlos: `Admisiones_Nexora.sql` y `Transacciones_Nexora.sql`.
El cargador reemplaza únicamente los dos inicializadores `DECLARE @fcha_inicio/@fcha_fin` por parámetros
enlazados (`CAST(:fecha_inicial AS DATE)`, `CAST(:fecha_final AS DATE)`); si el archivo cambia de forma y el
patrón no existe, la ejecución falla con un mensaje claro (guardia contra deriva).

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

## Ventana automática y reconciliación

**Hallazgo:** ninguna de las dos consultas expone una fecha de modificación. Filtran por la fecha de creación del
documento (`fcha_admsn`, `fcha_dcto`). Un registro antiguo que cambia después (estado, factura, valores) no vuelve a
entrar en una ventana de “solo ayer”. La fecha del documento no equivale a la fecha de modificación.

**Decisión:** la ejecución automática lee `[ayer − N días, ayer]` con `N = NEXORA_SYNC_AUTO_LOOKBACK_DAYS` (30 por
defecto). Releer no duplica ni sobrescribe sin motivo porque cada fila se compara por `hash_origen`: las filas sin
cambios cuentan como `sin_cambios` y no se tocan; las modificadas se actualizan.

**Límite:** un cambio en un registro con más de N días de antigüedad no se recoge automáticamente. Para ese caso se
usa una sincronización manual con el periodo deseado. Si en el futuro se expone una fecha de modificación en origen,
la ventana puede basarse en ella.

## Reglas de ejecución

- **Una sola ejecución activa:** índice único parcial en PostgreSQL sobre PENDING/RUNNING (la API responde 409) más un
  bloqueo consultivo (`pg_try_advisory_lock`) durante la ejecución.
- **Ejecución automática idempotente por día:** índice único parcial sobre `fecha_programada` para `AUTOMATICA`.
- **Reinicio del worker:** el cron es *stateless* y se reconstruye desde la configuración; si el worker arranca después de
  las 06:00 y no existe la ejecución automática de hoy, la ejecuta (recuperación). Las ejecuciones `RUNNING` encontradas al
  arrancar se marcan `FAILED` («Interrumpida por reinicio del worker»). **Operar una sola réplica.**
- **Transacciones:** una transacción de base de datos por entidad; el progreso se confirma entidad por entidad.
- **Errores:** una entidad fallida queda `FAILED`, sus dependientes `SKIPPED`; la ejecución nunca queda `SUCCESS` si
  alguna entidad no terminó bien. Estado final: `SUCCESS` (todas OK), `PARTIAL` (alguna OK y alguna con error),
  `FAILED` (ninguna OK).
- **Datos de NEXORA:** el upsert solo escribe columnas de origen; `id_estado_gestion` (default `PENDIENTE` en inserciones),
  `fecha_entrega_soportes`, `id_usuario_envia` y las devoluciones no se tocan. No se elimina nada por ausencia en origen.

## Configuración (variables de entorno)

| Variable | Defecto | Uso |
|---|---|---|
| `NEXORA_SYNC_AUTO_ENABLED` | `true` | Habilita la ejecución automática |
| `NEXORA_SYNC_SCHEDULE_HOUR` / `_MINUTE` | `6` / `0` | Hora programada (zona `NEXORA_SYNC_TIMEZONE`) |
| `NEXORA_SYNC_TIMEZONE` | `America/Bogota` | Zona horaria del cron |
| `NEXORA_SYNC_AUTO_LOOKBACK_DAYS` | `30` | Solapamiento de la ventana automática |
| `NEXORA_SYNC_POLL_INTERVAL_SECONDS` | `5` | Sondeo de ejecuciones pendientes y latido |
| `NEXORA_SYNC_SQL_DIR` | `/app/data_ips` (compose) | Carpeta con las consultas SQL (montada solo lectura) |

Las credenciales de SQL Server (`NEXORA_MSSQL_*`) se leen del entorno y no se escriben en el código.

## Operación

- Levantar: `docker compose up -d billing-worker` (depende de `postgres` y `migrate`).
- Salud: `python -m nexora.billing.worker --healthcheck` (éxito si el latido es reciente).
- Permisos: `facturacion.sincronizacion.ver` (consultar) y `facturacion.sincronizacion.ejecutar` (solicitar manual);
  ambos solo para `ADMINISTRADOR` por defecto.
