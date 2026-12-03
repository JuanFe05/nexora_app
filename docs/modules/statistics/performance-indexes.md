# Índices recomendados para los informes administrativos

Aplica a Consumo General, Facturación General y Secretaría Gerencia (consulta de Facturas Detalladas) y a la consulta de Admisiones de Consumo General.

> Estado: **propuesta sin verificar contra SQL Server real.** El orden de impacto es estimado a partir del código
> (`backend/src/nexora/statistics/infrastructure/queries/detailed_invoices.py` y `admissions.py`).
> Pruébelos primero en un entorno de pruebas y compare el plan de ejecución real y el resultado (conteos y totales)
> antes y después de cada índice.

## Antes de crearlos

1. Verifique que no exista ya un índice equivalente con otro nombre (`sys.indexes`).
2. Cree un índice a la vez, en horario de baja carga (`ONLINE = ON` si la edición lo permite).
3. Ejecute cada informe con un período real y compare el plan (`SET STATISTICS IO, TIME ON`) y los totales.
4. Los índices respetan el `ORDER BY` de la consulta, pero no el orden de empates incidentales. Confirme que
   los resultados siguen idénticos antes de promoverlos.

## Script (en orden de impacto estimado)

```sql
-- 1. Admisiones: rango de fecha usado por las dos pasadas (admissions.py:43-55,296-303).
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'tbAdmisiones') AND name=N'IX_stat_adm_date')
CREATE NONCLUSTERED INDEX IX_stat_adm_date ON tbAdmisiones(fcha_admsn,cnsctvo_admsns) INCLUDE(unco);

-- 2. Documentos directos por fecha (detailed_invoices.py:40-43,68-85).
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'tbTransacciones') AND name=N'IX_stat_tx_date')
CREATE NONCLUSTERED INDEX IX_stat_tx_date ON tbTransacciones(fcha_dcto)
INCLUDE(unco,cnsctvo_dcto,usro_mdfccn,unco_lgn_rlza,unco_estdo_rgstro,unco_dcto_rfrnca,tpo_dcto,unco_cnsldcn_rps,Unco_prmts_ley);

-- 3. Empresas de cada admisión (admissions.py:44-45,213-216).
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'tbAdmisionesEmpresas') AND name=N'IX_stat_ae_adm')
CREATE NONCLUSTERED INDEX IX_stat_ae_adm ON tbAdmisionesEmpresas(unco_admsns) INCLUDE(unco,unco_emprsa);

-- 4. Puntos de atención por admisión-empresa (admissions.py:46-49,234-237).
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'tbAdmisionesEmpresasPuntosAtencion') AND name=N'IX_stat_aep_ae')
CREATE NONCLUSTERED INDEX IX_stat_aep_ae ON tbAdmisionesEmpresasPuntosAtencion(unco_admsns_emprss) INCLUDE(unco);

-- 5. Servicios elegibles de admisión (admissions.py:48-54,76-78,236-237).
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'tbAdmisionesServiciosDetalle') AND name=N'IX_stat_asd_point')
CREATE NONCLUSTERED INDEX IX_stat_asd_point ON tbAdmisionesServiciosDetalle(unco_admsn_emprss_pnts_atncn)
INCLUDE(unco_prcdmnto) WHERE estdo=1 AND psr=1;

-- 6. Facturas agrupadas por fecha (detailed_invoices.py:45-50,87-105).
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'tbFacturasAgrupadas') AND name=N'IX_stat_fa_date')
CREATE NONCLUSTERED INDEX IX_stat_fa_date ON tbFacturasAgrupadas(fcha_dcto)
INCLUDE(unco,cnsctvo_fctrcn,usro_mdfccn,unco_lgn_rlza,unco_estdo_rgstro,unco_cnsldcn_rps,Unco_prmts_ley);

-- 7. Factura agrupada a transacciones (detailed_invoices.py:47-48,99-101).
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'tbTransaccionesFacturasAgrupadas') AND name=N'IX_stat_tfa_invoice')
CREATE NONCLUSTERED INDEX IX_stat_tfa_invoice ON tbTransaccionesFacturasAgrupadas(unco_fctra_agrpda) INCLUDE(unco_trnsccn);

-- 8. Formas de pago por transacción, en el orden de agregación (detailed_invoices.py:155-170).
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'tbTransaccionesFormasPago') AND name=N'IX_stat_pay_tx')
CREATE NONCLUSTERED INDEX IX_stat_pay_tx ON tbTransaccionesFormasPago(unco_trnsccn,unco) INCLUDE(unco_emprss_frma_pgs,vlr);
```

## Qué no se cambió en el SQL

No se reescribió ninguna consulta. Los rangos de fecha ya comparan columnas sin función, y los filtros
normalizados de código (`REPLACE`/`ISNULL`) no admiten una versión directa sin alterar qué filas pasan.
Las mejoras mayores (filtrar sede/empresa/línea antes del enriquecimiento, preagregar pagos) requieren
planes reales para validar que los totales no cambien.

## Tiempo de espera

Con estos informes el límite efectivo es el menor de: SQL Server (`NEXORA_MSSQL_QUERY_TIMEOUT_SECONDS`, 300 s)
y el proxy nginx (`proxy_read_timeout`, 330 s en `frontend/nginx.conf.template`).
