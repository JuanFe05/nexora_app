# Billing (Facturación) – Fase 1: análisis de fuentes y MER propuesto

Estado: **PROPUESTA PARA APROBACIÓN**. No hay migraciones, worker, endpoints, ETL ni cambios en backend/frontend.
Diagrama editable: [`mer-fase-1.drawio`](./mer-fase-1.drawio). Mermaid en la sección 6.

## 1. Inventario de `data_ips`

| Archivo | Tipo | Contenido |
|---|---|---|
| `Admisiones_Nexora.sql` | SQL Server (T-SQL) | Consulta de admisiones por empresa, ventana por `fcha_admsn` |
| `Transacciones_Nexora.sql` | SQL Server (T-SQL) | Consulta de transacciones (`tpo_dcto='T'`), ventana por `fcha_dcto` |
| `admisiones_nexora.xlsx` | Excel, 1 hoja `sheet1`, 274 filas, 24 columnas | Muestra 2026-12-01 a 2026-12-03 |
| `transacciones_nexora.xlsx` | Excel, 1 hoja `sheet1`, 205 filas, 28 columnas | Muestra 2026-12-01 a 2026-12-03 |

Sin subcarpetas. **No hay CSV**: las muestras son `.xlsx`. Sus encabezados coinciden 1:1 con los alias del SELECT
de su consulta. Son muestras de 3 días, no evidencia definitiva de producción.

## 2. Análisis de las consultas

### 2.1 Admisiones

- **Parámetros**: `@fcha_inicio`, `@fcha_fin` (inclusivos); tope exclusivo = fin + 1 día.
- **Tablas**: `tbAdmisiones`, `tbAdmisionesEmpresas`, `tbAdmisionesEmpresasPuntosAtencion`, `tbAdmisionesServiciosDetalle`,
  `tbAdmisionesSuministrosDetalle`, `tbEmpresas`, `tbTipoEmpresa`, `tbAfiliados`, `tbTiposDocumentos`, `tbSexos`,
  `tbEstadosRegistros`, `tbTransacciones`, `tbParametrosLey`, función `dbo.fnobtenerDefinicionProcedimento`.
- **Cadena de JOIN**: `tbAdmisiones → tbAdmisionesEmpresas (ae) → ...PuntosAtencion (aep) → detalle (servicios ∪ suministros)`.
  Luego `adm→afiliado→tipo doc`, `adm→sexo`, `adm→estado`, `ae.unco_emprsa→empresa→tipo empresa`. Facturas vía `aep→detalle→tbTransacciones→tbParametrosLey`.
- **Filtros**: `fcha_admsn` en ventana; `ae.unco_emprsa IS NOT NULL`; detalle `estdo=1 AND psr=1`;
  `EXISTS` servicio cuyo procedimiento resuelto por `fnobtenerDefinicionProcedimento(empresa, procedimiento, 1)` = `'890701'`;
  facturas solo con prefijo `FE01` o `SF`.
- **Agrupación/cálculo**: `cte_adm` agrupa por `(admisión, admisión-empresa, empresa)` y suma `cntdd*vlr_untro` → `vlr_ttl`
  (CAST a BIGINT, **trunca decimales**). `nmro_fctra` = `STRING_AGG` de `prefijo-consecutivo` distintos separados por `', '`.
- **Granularidad real**: *admisión-empresa* (la CTE agrupa por `ae.unco`), pero el SELECT **no expone `ae.unco`**: solo `adm.unco`.
  Si una admisión tiene dos empresas que cumplen el filtro, saldrán dos filas con el mismo `unco`.
  En la muestra no ocurre (274 `unco` distintos en 274 filas), pero la consulta no lo impide.
- **Identificadores**: `unco` (= `tbAdmisiones.unco`), `cnsctvo_admsn` (con `ISNULL(…,0)`), `unco_emprsa`, `unco_tpo_emprsa`.
  **No se expone** `unco` de afiliado, tipo documento, sexo ni estado.
- **Dependencias**: comparte con Transacciones los catálogos (tipo empresa, tipo doc, sexo, estados) y las entidades empresa y paciente.
  **No existe llave que enlace una admisión con una transacción** (`tbTransacciones` se usa solo para armar `nmro_fctra`, sin exponer su `unco`).

### 2.2 Transacciones

- **Tablas**: `tbTransacciones`, `tbAfiliadosEmpresas`, `tbEmpresas`, `tbTipoEmpresa`, `tbAfiliados`, `tbTiposDocumentos`,
  `tbSexos`, `tbEstadosRegistros`, `tbTransaccionesServicios`, `tbTransaccionesSuministros`, `tbTransaccionesFacturasAgrupadas`,
  `tbFacturasAgrupadas`, `tbParametrosLey`.
- **Relaciones**: `t.Unco_afldo_emprsa → tbAfiliadosEmpresas (ae) → unco_emprsa → tbEmpresas`; `ae.unco_afldo → tbAfiliados`;
  `t.unco_tpo_idntfccn → tbTiposDocumentos`; `t.unco_sxo → tbSexos`; `t.unco_estdo_rgstro → tbEstadosRegistros`.
- **Filtros**: `fcha_dcto` en ventana; `tpo_dcto='T'`; `ae.unco_emprsa NOT IN (244, 245, 1)` (**IDs de empresa fijos en el código**).
- **Cálculos**: `vlr_ttl` = suma `cntdd*vlr_untro` de servicios y suministros (sin filtro de estado, a diferencia de Admisiones);
  `vlr_lqdd_pcnte` = `vlr_pgo`; `vlr_crgo_entdd` = `vlr_ttl - vlr_lqdd_pcnte` (derivado). `cnsctvo_fctra_agrpda` = `TOP 1 … ORDER BY cnsctvo_fctrcn DESC`
  (si hubiera varias facturas agrupadas, **solo se expone una**).
- **Granularidad**: una fila por `tbTransacciones.unco` (sin multiplicadores de JOIN; los `OUTER APPLY` devuelven una fila).
- **Datos del paciente**: nombres, documento, tipo doc, sexo y teléfono vienen del **propio registro de la transacción**
  (snapshot), mientras que `fcha_ncmnto` viene de `tbAfiliados`. En Admisiones todo viene de `tbAfiliados` (salvo sexo, de `adm.unco_sxo`).

## 3. Análisis de las muestras (xlsx)

| Hallazgo | Admisiones (274) | Transacciones (205) |
|---|---|---|
| `unco` único | Sí (109304–109577) | Sí (854072–…) |
| Consecutivo único | `cnsctvo_admsn` único en la muestra | `nmro_trnsccn` único en la muestra |
| Fechas | `YYYY-MM-DD HH:MM:SS` y `YYYY-MM-DD`, sin zona horaria | igual |
| Nulos/vacíos | `nmro_fctra` vacío 274/274; `sgndo_nmbre` 80; `sgndo_aplldo` 15; `tlfno` 10 | `cnsctvo_fctra_agrpda` vacío 194; `sgndo_nmbre` 75; `sgndo_aplldo` 12; `tlfno` 21 |
| Estado origen | solo `1 ABIERTO` | `2 CERRADO` (202), `3 ANULADO` (3) |
| Empresas | 20 distintas, 17 NIT | 14 distintas, 13 NIT; 9 comunes con admisiones |
| Pacientes | 268 documentos distintos en 274 filas (6 repiten) | 152 en 205 filas; 5 comunes con admisiones |
| Tipos doc | CC, RC, TI, PT | CC, TI, RC, CE, PT |
| Sexo | F / M | F / M |
| Valores | `vlr_ttl` > 0 siempre | 1 con `vlr_ttl = 0` (anulada); `vlr_crgo_entdd` nunca negativo |

Las columnas vacías vienen como `''` por los `ISNULL(…,'')` de la consulta, no como NULL real (salvo `sgndo_*`, `nmro_trnsccn`).

## 4. Inconsistencias y riesgos de integridad

1. **Falta el identificador estable del afiliado**. `tbAfiliados.unco` (`adm.unco_afldo`, `ae.unco_afldo`) existe en las consultas pero **no se selecciona**.
   Solo queda la clave natural `(tipo documento, número)`. En la muestra es consistente (ningún número con dos tipos), pero no está garantizado.
2. **Deriva de nombres entre fuentes**: documento `29497228` aparece en transacciones como `BARBARA / SAENZ, ALCALA` y también `SAENZ / BARBARA, ALCALA`
   (nombres invertidos; el snapshot de la transacción no es confiable como maestro). Entre admisiones y transacciones, los 5 pacientes comunes coinciden.
3. **Granularidad de admisiones ambigua** (ver 2.1): `unco` podría repetirse; `ae.unco` no se expone.
4. **NIT compartido por varias empresas**: `805001157` (242 y 243), `800088702` (69 y 256), `900226715` (23 y 246). Se distinguen por tipo de empresa/régimen (contributivo vs subsidiado).
   Confirma que **no** puede haber UNIQUE sobre NIT. La identidad de empresa es `unco`.
5. **Catálogos sin ID de origen**: tipo documento, sexo y estado solo exponen `cdgo` + `dscrpcn`; tipo empresa solo `unco` + `dscrpcn` (sin código).
   Solo se conocen los valores que aparecen en las muestras (no hay consulta de catálogo completa).
6. **Sin fecha de actualización en origen**: ninguna consulta expone `fcha_mdfccn` ni similar. Las ventanas filtran por fecha de creación
   (`fcha_admsn`, `fcha_dcto`): cambios posteriores (estado, valor, factura) **no son detectables por ventana de fechas**; solo por hash o re-lectura.
7. **Factura**: `nmro_fctra` de admisiones es multivalor (`', '`) y 100% vacía en la muestra; `cnsctvo_fctra_agrpda` pierde facturas adicionales por `TOP 1`.
   Formato `prefijo-consecutivo` (`SF-17822`); si el prefijo es vacío solo viene el consecutivo.
8. **Sentinelas**: `cnsctvo_admsn` = 0 si es NULL; `''` en lugar de NULL en códigos, teléfono y estados. Deben normalizarse a NULL al sincronizar.
9. **Valores BIGINT**: `vlr_ttl` se calcula con DECIMAL(18,3) y se castea a BIGINT (pérdida de decimales, sin redondeo explícito).
10. **Filtros de negocio en código**: procedimiento `890701` y empresas `244, 245, 1` excluidas. Un cambio de estos criterios cambia el universo sincronizado sin aviso.
11. **Semántica distinta de `vlr_ttl`**: admisiones suma solo detalle activo (`estdo=1, psr=1`) y solo de la empresa; transacciones suma sin filtro. No son comparables.
12. **Texto**: `PERMISO POR PROTECCION TEMPORA` (descripción truncada en origen). Sin caracteres corruptos en el archivo (`U+FFFD` ausente).
13. **`ANULADO` existe en dos catálogos con significados distintos**: estado de origen (`3 ANULADO`) y estado de gestión `ANULADO` (decisión de NEXORA). Deben permanecer separados.
14. **Numeración**: `cnsctvo_dcto`/`cnsctvo_admsns` pueden reiniciarse por sede/tipo/año; no hay evidencia de unicidad global.

## 5. Diccionario de datos (origen → destino)

Convención de nombres: esquema `billing`, tablas y columnas en español `snake_case`, UUID PK, `TIMESTAMPTZ`.
Columnas de trazabilidad (`+T`) en entidades sincronizadas: `origen_id`, `hash_origen CHAR(64)`, `fecha_actualizacion_origen TIMESTAMPTZ NULL` (hoy sin fuente),
`fecha_ultima_sincronizacion`, `fecha_creacion`, `fecha_actualizacion`.

### Catálogos (sincronizados)

| Destino | Columna | Origen (alias) | Tabla SQL Server |
|---|---|---|---|
| `tipos_empresas` | `origen_id` UQ | `unco_tpo_emprsa` | `tbTipoEmpresa.unco` |
| | `descripcion` | `dscrpcn_tpo_emprsa` | `tbTipoEmpresa.dscrpcn` |
| `tipos_documentos` | `codigo` UQ | `cdgo_tpo_dcmnto` | `tbTiposDocumentos.cdgo` |
| | `descripcion` | `dscrpcn_tpo_dcmnto` | `.dscrpcn` |
| `sexos` | `codigo` UQ | `cdgo_sexo` | `tbSexos.cdgo` |
| | `descripcion` | `dscrpcn_sexo` | `.dscrpcn` |
| `estados_origen` | `codigo` UQ | `cod_estdo_admsn` / `cod_estdo_trnsccn` | `tbEstadosRegistros.cdgo` |
| | `descripcion` | `estdo_admsn` / `estdo_trnsccn` | `.dscrpcn` |

`origen_id` en tipos_documentos/sexos/estados_origen es NULL-able: solo se llenará si se agrega `unco` a la consulta.

### Catálogo NEXORA (no sincroniza)

`estados_gestion(id, codigo UQ, nombre, fecha_creacion)` sembrado con: `PENDIENTE/Pendiente`, `ENTREGADO/Entregado`, `NO_FACTURABLE/No facturable`, `DEVUELTO/Devuelto`, `ANULADO/Anulado`. CHECK o FK impiden otros valores; sin columnas de trazabilidad de origen.

### empresas

| Destino | Origen | Notas |
|---|---|---|
| `origen_id` UQ | `unco_emprsa` (`tbEmpresas.unco`) | Identidad estable |
| `tipo_empresa_id` FK NULL | `unco_tpo_emprsa` | `emp.unco_tpo_emprsa` no es nulo en las muestras; el JOIN a `tbTipoEmpresa` es LEFT |
| `nit` VARCHAR(30) NULL, **sin UNIQUE** | `nro_idntfccn_emprsa` (`nro_idntfccn`) | Texto; sin dígito de verificación visible |
| `nombre_corto` | `dscrpcn_crta_emprsa` (`dscrpcn_crta`) | Ej. `EPS SURA` |

### pacientes

| Destino | Origen | Notas |
|---|---|---|
| `tipo_documento_id` FK, `numero_documento` | `cdgo_tpo_dcmnto`, `nmro_idntfccn` | `UNIQUE(tipo_documento_id, numero_documento)` |
| `primer_nombre`, `segundo_nombre`, `primer_apellido`, `segundo_apellido` | `prmr_nmbre`… | `segundo_*` NULL si vacío |
| `fecha_nacimiento` DATE | `fcha_ncmnto` | |
| `sexo_id` FK NULL | `cdgo_sexo` | `''` → NULL |
| `telefono` NULL | `tlfno` | Resultado de COALESCE de varias fuentes; `''` → NULL |
| `origen_id` BIGINT NULL | *(no disponible hoy)* `tbAfiliados.unco` | UNIQUE parcial cuando exista |

### admisiones

| Destino | Origen | Notas |
|---|---|---|
| `origen_admision_id` BIGINT | `unco` (`tbAdmisiones.unco`) | |
| `empresa_id` FK NOT NULL | `unco_emprsa` | |
| **`UNIQUE(origen_admision_id, empresa_id)`** | | Refleja la granularidad admisión-empresa |
| `consecutivo` BIGINT NULL, índice no único | `cnsctvo_admsn` | 0 → NULL |
| `fecha_admision` TIMESTAMP→TIMESTAMPTZ | `fcha_admsn` | Interpretar en `America/Bogota` |
| `numero_factura` TEXT NULL, no único | `nmro_fctra` | Multivalor `', '`; `''` → NULL |
| `paciente_id` FK NOT NULL | `nmro_idntfccn` + tipo doc | |
| `estado_origen_id` FK | `cod_estdo_admsn` | |
| `valor_total` BIGINT | `vlr_ttl` | |
| `estado_gestion_id` FK NOT NULL DEFAULT `PENDIENTE` | — (NEXORA) | Nunca sobrescrito por sync |

### transacciones

| Destino | Origen | Notas |
|---|---|---|
| `origen_id` UQ | `unco` (`tbTransacciones.unco`) | |
| `numero_transaccion` VARCHAR, índice no único | `nmro_trnsccn` | |
| `fecha_transaccion` | `fcha_dcto` | |
| `numero_factura_agrupada` NULL, no único | `cnsctvo_fctra_agrpda` | |
| `empresa_id`, `paciente_id`, `estado_origen_id` | `unco_emprsa`, doc, `cod_estdo_trnsccn` | |
| `valor_total`, `valor_liquidado_paciente` BIGINT | `vlr_ttl`, `vlr_lqdd_pcnte` | |
| `valor_cargo_entidad` | `vlr_crgo_entdd` | Derivada: columna `GENERATED ALWAYS AS (valor_total - valor_liquidado_paciente) STORED` |
| `estado_gestion_id` FK NOT NULL DEFAULT `PENDIENTE` | — (NEXORA) | |

### ejecuciones_sincronizacion (monitoreo mínimo)

`id`, `consulta` (admisiones/transacciones/catalogos), `fecha_inicio_ventana`, `fecha_fin_ventana`, `estado` (`EN_CURSO/OK/PARCIAL/ERROR`),
`iniciada_en`, `finalizada_en`, `leidos`, `insertados`, `actualizados`, `sin_cambios`, `con_error`, `mensaje_error`.
Sin tabla de detalle por registro (se amplía solo si se necesita). Las filas de admisiones/transacciones pueden referenciar la última ejecución mediante `ultima_ejecucion_id` FK NULL (opcional).

### Separación sincronizado vs. gestión

Cada tabla operativa tiene dos bloques: **columnas de origen + trazabilidad** (únicas que el upsert puede escribir, con lista explícita)
y **columnas NEXORA** (`estado_gestion_id` y futuras). El upsert usa `INSERT … ON CONFLICT (llave de origen) DO UPDATE SET <solo columnas origen>`
y solo actualiza si `hash_origen` cambió; `estado_gestion_id` toma `PENDIENTE` únicamente en el INSERT. El `hash_origen` = SHA-256 de las columnas de origen normalizadas (orden fijo).
No se borra nada por ausencia en la ventana.

## 6. Diagrama (Mermaid)

```mermaid
erDiagram
    tipos_empresas ||--o{ empresas : clasifica
    tipos_documentos ||--o{ pacientes : identifica
    sexos |o--o{ pacientes : describe
    empresas ||--o{ admisiones : "factura a"
    empresas ||--o{ transacciones : "factura a"
    pacientes ||--o{ admisiones : atendido
    pacientes ||--o{ transacciones : atendido
    estados_origen ||--o{ admisiones : "estado origen"
    estados_origen ||--o{ transacciones : "estado origen"
    estados_gestion ||--o{ admisiones : "estado gestion"
    estados_gestion ||--o{ transacciones : "estado gestion"

    tipos_empresas { uuid id PK
        bigint origen_id UK
        varchar descripcion }
    tipos_documentos { uuid id PK
        varchar codigo UK
        varchar descripcion }
    sexos { uuid id PK
        varchar codigo UK
        varchar descripcion }
    estados_origen { uuid id PK
        varchar codigo UK
        varchar descripcion }
    estados_gestion { uuid id PK
        varchar codigo UK
        varchar nombre }
    empresas { uuid id PK
        bigint origen_id UK
        uuid tipo_empresa_id FK
        varchar nit "sin unique"
        varchar nombre_corto }
    pacientes { uuid id PK
        uuid tipo_documento_id FK
        varchar numero_documento "UK con tipo"
        varchar primer_nombre
        varchar primer_apellido
        date fecha_nacimiento
        uuid sexo_id FK
        varchar telefono }
    admisiones { uuid id PK
        bigint origen_admision_id "UK con empresa_id"
        uuid empresa_id FK
        uuid paciente_id FK
        bigint consecutivo
        timestamptz fecha_admision
        text numero_factura
        uuid estado_origen_id FK
        bigint valor_total
        uuid estado_gestion_id FK }
    transacciones { uuid id PK
        bigint origen_id UK
        uuid empresa_id FK
        uuid paciente_id FK
        varchar numero_transaccion
        timestamptz fecha_transaccion
        varchar numero_factura_agrupada
        uuid estado_origen_id FK
        bigint valor_total
        bigint valor_liquidado_paciente
        uuid estado_gestion_id FK }
    ejecuciones_sincronizacion { uuid id PK
        varchar consulta
        varchar estado
        timestamptz iniciada_en
        int leidos }
```

## 7. Relaciones y cardinalidades

- `tipos_empresas 1 — N empresas`: toda empresa tiene un tipo (`te` es LEFT JOIN: el FK admite NULL si en producción aparece una empresa sin tipo).
- `tipos_documentos 1 — N pacientes`, `sexos 0..1 — N pacientes`.
- `empresas 1 — N admisiones` y `empresas 1 — N transacciones`: la empresa es obligatoria (JOIN interno en ambas consultas).
  Una admisión *puede* tener varias empresas en origen (`tbAdmisionesEmpresas`), lo que se modela como **varias filas** de `admisiones` con la misma `origen_admision_id` y distinta empresa.
  Una transacción tiene exactamente una empresa (vía afiliado-empresa).
- `pacientes 1 — N admisiones/transacciones`.
- `estados_origen 1 — N` ambas; `estados_gestion 1 — N` ambas (NOT NULL, default `PENDIENTE`).
- **Sin relación admisión–transacción**: no existe llave en las consultas. No se crea.
- Propiedad de datos: todo en el esquema `billing`; no se referencian tablas de `iam` ni `statistics`. `statistics` ya lee facturación directo de SQL Server
  (`general_billing`, `detailed_invoices`); no se toca ni se duplica, y los puede migrar a consumir `billing` más adelante bajo otra decisión.
  Los catálogos son propios de `billing` porque nacen de las consultas de este contexto.

## 8. Decisiones pendientes de confirmar

| # | Decisión | Recomendación |
|---|---|---|
| D1 | Llave de admisión: ¿una admisión puede tener varias empresas facturables con 890701? | Mantener `UNIQUE(origen_admision_id, empresa_id)`. Mejor aún, exponer `ae.unco` (`unco_admsn_emprsa`) en la consulta y usarlo como `origen_id` UNIQUE. |
| D2 | Exponer `af.unco AS unco_afldo` en ambas consultas | Sí; lo habilita como `pacientes.origen_id`. Hasta entonces la clave es `(tipo, número)`. |
| D3 | Exponer `td.unco`, `sx.unco`, `era.unco` y consultas dedicadas de catálogo (`tbTipoEmpresa`, `tbTiposDocumentos`, `tbSexos`, `tbEstadosRegistros`) | Sí; evita descubrir catálogos solo por uso y permite `origen_id` en todos. |
| D4 | Fuente de verdad de nombres del paciente | Admisiones (desde `tbAfiliados`) tiene prioridad; transacciones solo crea/completa si no existe, sin sobrescribir. |
| D5 | ¿Existe una fecha de modificación en origen (`fcha_mdfccn`)? | Preguntar al DBA; si existe, añadirla. Si no, sincronización por ventana móvil + hash. |
| D6 | Paciente/empresa nulos por LEFT JOIN | `paciente_id` NOT NULL; registros sin documento van a la ejecución como error, no se insertan. |
| D7 | Precisión monetaria (BIGINT vs NUMERIC(18,3)) | Mantener BIGINT mientras la consulta lo entregue; revisar si hay decimales relevantes. |
| D8 | Nombres de tablas: se pidieron plurales (`tipos_empresas`…), pero el proyecto usa singular (`usuario`, `rol`, `cuota_moderadora`) | Usar nombres pedidos en plural, esquema `billing` (paquete `nexora/billing`, coherente con `statistics`/`identity_access`). Confirmar. |
| D9 | Teléfono: ¿dato del paciente o de cada atención? | En `pacientes` (último conocido). |
| D10 | Facturas múltiples (admisión `STRING_AGG`; transacción `TOP 1`) | Mantener texto; normalizar a tabla `facturas` solo si se requiere gestionar por factura. |
| D11 | Historial de cambios de `estado_gestion` y campos de gestión adicionales (observaciones, usuario, fecha) | Fuera de esta fase; añadir tabla de historial después de validar el flujo. |
| D12 | Estados de gestión: `ANULADO` de gestión vs `ANULADO` de origen | ¿Se propaga automáticamente la anulación de origen? Recomendado: no; solo se muestra. |
| D13 | Uso de `ReadOnlyQuery` de `integration_management` con estas consultas (usan `DECLARE`/CTE y parámetros de fecha) | Evaluar en la fase ETL. |

## 9. Revisión de `data_ips/facturacion.drawio` (tu diagrama)

Confirmación recibida: los `unco` son las **claves primarias en SQL Server**. Consecuencias: `unco` de empresa, tipo de empresa, transacción y admisión
son llaves de origen estables; `tbAfiliados.unco`, `tbTiposDocumentos.unco`, `tbSexos.unco` y `tbEstadosRegistros.unco` también lo son, pero **las consultas actuales no los exponen**
(D2 y D3 pasan a ser una modificación concreta de las consultas, no una duda sobre su existencia).

Tu diagrama tiene 14 tablas (8 pedidas + `estados_gestion`, `devoluciones_admisiones`, `devoluciones_transacciones`, `estados_devoluciones`) y 15 FK. Contraste con las fuentes:

| # | Tu diagrama | Contraste con evidencia | Ajuste propuesto |
|---|---|---|---|
| R1 | `admisiones.numero_factura` UK y `transacciones.numero_factura` UK | Contradice la regla de no unicidad en facturas. `nmro_fctra` de admisiones es multivalor (`', '`) y `cnsctvo_fctra_agrpda` es una factura **agrupada**: por definición agrupa varias transacciones | Quitar UK; índice normal |
| R2 | `numero_admision` UK, `numero_transaccion` UK | Únicos en la muestra de 3 días; sin evidencia global (consecutivos pueden reiniciarse por sede/año). La unicidad ya la da `codigo_origen` | Quitar UK; índice normal |
| R3 | `codigo_origen` varchar UK (admisiones/transacciones) | Es `unco` (numérico en las muestras). Admisiones: la consulta puede repetir `unco` si una admisión tiene 2 empresas | `origen_id` BIGINT. Transacciones UK; admisiones según D1 |
| R4 | `pacientes.numero_documento` UK solo | Un mismo número puede existir con otro tipo de documento | `UNIQUE(id_tipo_documento, numero_documento)` + `origen_id` (afiliado `unco`) cuando se exponga |
| R5 | `pacientes` sin llave de origen ni hash | Sin `unco` de afiliado no hay identidad estable | Añadir `origen_id`, `hash_origen`, `fecha_sincronizacion` |
| R6 | `estados_gestion` sin `codigo` (nombre, descripcion, estado) | El requerimiento define código (`PENDIENTE`…) + nombre | Añadir `codigo` UK; `nombre` = Pendiente, etc. |
| R7 | `empresas.codigo_empresa`, `tipos_empresas.codigo_tipo_empresa` | Equivalen al `unco` (las consultas no traen otro código) | Renombrar/tipar como `origen_id` BIGINT, o documentar que contienen `unco` |
| R8 | `fecha_nacimiento` timestamp; fechas timestamp | Origen entrega `YYYY-MM-DD` y `YYYY-MM-DD HH:MM:SS` sin zona | `DATE` y `TIMESTAMPTZ` (zona `America/Bogota`) |
| R9 | `fecha_actualizacion_origen` | Ninguna consulta la entrega | Mantener NULL-able; sin fuente hoy (D5) |
| R10 | `transacciones` sin `valor_liquidado_paciente`/`valor_cargo_entidad` | Están en la consulta (`vlr_lqdd_pcnte`, `vlr_crgo_entdd`) | Añadirlas (la segunda derivada/generada) |
| R11 | `admisiones` sin `consecutivo` separado | `cnsctvo_admsn` es `numero_admision` | Cubierto por `numero_admision`, no único |
| R12 | `id_usuario_envia`, `id_usuario_devuelve`, `id_usuario_responsable` | Usuarios pertenecen a `iam.usuario` (otro contexto); ninguna fuente SQL Server los aporta | Referencia por UUID; decidir FK física o lógica (Q2) |
| R13 | `devoluciones_*` (x2) + `estados_devoluciones` | No existen en las fuentes: son procesos propios de NEXORA, no sincronizados. Fuera del alcance listado en la Fase 1; solapan con el estado de gestión `DEVUELTO`. Además `estados_devoluciones.updated_at` duplica `fecha_actualizacion` | Mantener solo si se confirma; evaluar una única tabla `devoluciones` con tabla puente |
| R14 | `fecha_entrega_soportes`, `id_usuario_envia` en operativas | Datos de gestión NEXORA; no vienen de origen | Agruparlos como columnas de gestión que el sync nunca escribe |
| R15 | Sin entidad de monitoreo de sincronización | Requerida por la sección 5 del encargo | Añadir `ejecuciones_sincronizacion` |
| R16 | Los 15 FK del diagrama | Coinciden con las relaciones respaldadas por las consultas (sin admisión–transacción) | Sin cambios |

### Decisiones tomadas (respuesta del usuario)

- **Q1 – Unicidad**: se mantiene UK en `numero_admision` y `numero_transaccion`; **sin UK** en `numero_factura`. Riesgos aceptados que deben verificarse con datos de producción
  antes de la migración: (a) los consecutivos solo son únicos en la muestra de 3 días; (b) si una admisión tiene varias empresas (D1), cada fila repetiría el mismo
  `numero_admision` y la UK fallaría. Verificación propuesta (solo lectura, ejecutada por ti en SQL Server): `GROUP BY cnsctvo_admsns HAVING COUNT(*)>1` en `tbAdmisiones`,
  `GROUP BY cnsctvo_dcto WHERE tpo_dcto='T' HAVING COUNT(*)>1` en `tbTransacciones`, y admisiones con más de una fila en `tbAdmisionesEmpresas`.
- **Q2 – Devoluciones**: `devoluciones_admisiones`, `devoluciones_transacciones` y `estados_devoluciones` se incluyen en el MER como entidades propias de NEXORA (sin sincronización),
  con los ajustes R13 (quitar `updated_at` duplicado) y R14.
- **Q3 – Usuarios**: `id_usuario_*` son UUID lógicos hacia `iam.usuario`, **sin FK física** (validación en la capa de aplicación). El resto de ajustes R1–R16 se asumen propuestos hasta tu confirmación.

## 10. Implementación del modelo (estado)

Implementado en la rama `feature/billing-context` (sin worker, ETL ni endpoints):

- Modelos: `backend/src/nexora/billing/infrastructure/persistence/models.py`; constantes de estados de gestión en `billing/domain/management_status.py`.
- Migración `0009_billing_schema` (esquema `billing`, siembra de `estados_gestion` con UUID fijos; el DEFAULT de `id_estado_gestion` apunta a `PENDIENTE`).
- Tests: `backend/tests/integration/test_billing_migration.py` (ida/vuelta, semilla exacta, UNIQUE y no-UNIQUE, estado inicial, columna generada, sin FK a `iam`).
- Nombres de columnas siguen tu `facturacion.drawio` (`id_paciente`, `id_estado_gestion`…). Diferencias aplicadas: R1–R11, R14, R15 (ver sección 9); `id_origen BIGINT` reemplaza `codigo_origen`/`codigo_empresa`; `estados_devoluciones` sin `updated_at`; `valor_total` es `NUMERIC(18,3)`.
- Supuestos explícitos: D1 → una fila por admisión (`id_origen` UNIQUE; la sincronización debe reportar duplicados como error, no sobrescribir); D2/D3 → `id_origen` NULL-able en pacientes y catálogos sin `unco`; D5 → `fecha_actualizacion_origen` NULL-able.
- `estados_devoluciones` no se siembra: no hay valores definidos en las fuentes ni en tu pedido.
- Pendiente fuera de esta fase: `alembic check` reporta un drift previo ajeno (`ix_rol_permiso_permiso_id` en `iam`), no introducido aquí.

## 11. Siguiente paso

Revisar y aprobar (o corregir) D1–D13 y el MER. Después: migración Alembic del esquema `billing`, modelos y semilla de `estados_gestion`,
y luego worker de sincronización.

## Retiro de tablas heredadas (0020)

La migración `0020_billing_drop_legacy_returns` elimina `billing.devoluciones_admisiones`
y `billing.devoluciones_transacciones`, reemplazadas por `billing.devoluciones*` (0016/0018).
Aborta si alguna contiene filas e informa tabla y cantidad; no elimina datos silenciosamente.
El downgrade recrea las dos tablas vacías, sin restaurar datos. Los catálogos
`estados_devoluciones` y `motivos_devoluciones` se conservan para Catálogos y el modelo vigente.
