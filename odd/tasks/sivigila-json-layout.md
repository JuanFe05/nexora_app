# Notificación SIVIGILA JSON — fase 4 (diseño y orden de campos)

Sobre la fase 3 (`odd/tasks/sivigila-json-consolidation.md`, commit 9de8921).

## Specs
- S1 Campos: los originales del JSON primero; los derivados al final, en este orden: `numDocumentoUsuario`, `numDocumentoIdObligado`, `diaAtencion`, `mesAtencion`, `tipoRegimen`, `CUPS_ID_DIA_MES`. Las columnas de asociación `numFactura`, `usuario_consecutivo` y `usuario_tipoDocumentoIdentificacion` van también al final, antes de los derivados.
- S2 Eliminar `archivoOrigen` de todas las tablas, exportaciones y estructuras de presentación. Se conserva el nombre del archivo solo en el estado de importación.
- S3 `tipoRegimen` sigue como derivado (`Subsidiado` / `Contributivo`), al final.
- S4 Indicadores: sin indicadores si no hay archivos procesados. Con archivos: Transacciones, Usuarios, Consultas, Procedimientos, Régimen Subsidiado, Régimen Contributivo. Los dos de régimen = total real de registros procesados de ese régimen (suma de filas de sus cuatro tablas); se recalculan con cada importación y cada limpieza. Nunca valores fijos.
- S5 Pestañas: solo Transacción, Usuarios, Consultas y Procedimientos que tengan filas; sin filas en ninguna, estado vacío sin tablas. Consolidadas por ambos regímenes.
- S6 Botón «Limpiar» (sustituye «Limpiar todo»), reutilizando exactamente el componente de botón «Limpiar» ya existente en NEXORA (ver `ConsultationFilters`/`ReportFilters` en `frontend/src/features/statistics/shared` o lab-consumption). Mantiene la confirmación destructiva y limpia archivos y resultados de ambos regímenes.
- S7 Estandarización visual con la página «Notificación SIVIGILA» (encabezado, filtros, tarjetas, indicadores, pestañas, tablas), sin estilos nuevos.
- S8 No modificar las reglas de transformación ni la lógica de importación. Contadores siempre calculados desde datos reales.
- S9 Aplicar a ambos regímenes.

## Tasks
- T1 S1,S2,S3,S4 (datos) backend: orden de columnas, sin archivoOrigen, `regimenes` con totales por régimen en `/datos`; tests primero. — worker backend
- T2 S4,S5,S6,S7 frontend: indicadores, pestañas condicionales, estado vacío, botón Limpiar reutilizado, estructura visual de SIVIGILA; tests primero. — worker frontend (después de T1)
- T3 verificación con SF18124 y contributivo sintético, docs, suites.

## Decisiones del agente (revisar)
- Totales por régimen = suma de filas de sus cuatro tablas. Si preferís otra definición (p. ej. solo transacciones o solo consultas+procedimientos), es un cambio de una función.
- Columnas de asociación (`numFactura`, `usuario_consecutivo`, `usuario_tipoDocumentoIdentificacion`) van después de los originales y antes de los derivados.

## Log
- L1 (usuario) «Ajustar el diseño y funcionamiento del módulo «Notificación SIVIGILA JSON» [...] derivados al final, eliminar archivoOrigen, indicadores de seis valores sin datos al inicio, pestañas condicionales, botón Limpiar reutilizado, estandarización visual con Notificación SIVIGILA, sin tocar reglas ni importación.»
