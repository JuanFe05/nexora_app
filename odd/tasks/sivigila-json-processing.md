# Notificación SIVIGILA JSON — fase 2 (procesamiento y tablas)

Sobre la fase 1 (`odd/tasks/sivigila-json-import.md`, commits 9750ae7..acffa11).

## Specs
- S1 Mantener el botón «Importar archivos» y el modal con JSON de Régimen Subsidiado y Contributivo. Al confirmar, procesar automáticamente cada archivo.
- S2 Procesamiento: validar la estructura; extraer la transacción; recorrer usuarios; extraer `usuarios[].servicios.consultas[]` y `usuarios[].servicios.procedimientos[]`; aplanar en registros independientes; asociar cada servicio con su usuario; identificar cada registro según su régimen.
- S3 Eliminar «Estado de importación» como contenido principal; nombre de archivo y estado quedan como información secundaria.
- S4 Indicadores: Transacciones, Usuarios, Consultas, Procedimientos; se actualizan según el régimen seleccionado.
- S5 Selector de régimen: Régimen Subsidiado / Régimen Contributivo.
- S6 Pestañas: 1 Transacción, 2 Usuarios, 3 Consultas, 4 Procedimientos; cada una una tabla real con todos los campos de su estructura.
- S7 Tablas: 10 registros iniciales, paginación, scroll horizontal, exportación, total real de registros, códigos/identificaciones/valores originales sin alteraciones.
- S8 Regímenes independientes: datos y resultados propios; importar uno o ambos; un error en un archivo no afecta al otro.
- S9 Mantener la arquitectura actual de NEXORA y componentes TailAdmin.
- S10 Campos derivados: DIFERIDOS (L2). No calcular ni inventar ninguno.

## Tasks
- T1 S2,S8 backend: pipeline puro de aplanado, procesado en la carga, endpoint de datos y exportación por tabla (tests primero) — worker
- T2 S1,S3–S9 frontend: indicadores, selector, pestañas, tablas y exportación (tests primero) — worker
- T3 verificación con data_ips/SF18124.json (esperado: 1 transacción, 404 usuarios, 457 consultas, 1222 procedimientos), docs, revisión — parent

## Log
- L1 (usuario) «Corregir el funcionamiento del módulo «Notificación SIVIGILA JSON» de NEXORA. Actualmente, después de importar los archivos, únicamente se muestran tarjetas con el estado de importación [...] El objetivo es importar, procesar, transformar y visualizar los datos [...] Calcular todos los campos derivados definidos para Consultas y Procedimientos. [...] no limitarse a registrar que un archivo fue importado.» (detalle en S1–S9)
- L2 (usuario) Ante la falta de definición de los derivados en el repo eligió «Primero sin derivados».
- L3 (decisión) `tipoDocumentoIdentificacion`/`numDocumentoIdentificacion` del servicio son campos propios del servicio; la asociación con el usuario usa columnas aparte (`usuario_*`).
- L4 Claves reales: usuario 11 campos + servicios; consulta 24; procedimiento 27; los nombres se conservan como encabezados.
- L5 (evidencia) T1+T2 en un commit sobre acffa11. SF18124: 1/404/457/1222 filas, 5/13/29/32 columnas; valores de consultas intactos; CSV y XLSX de las 4 tablas OK.
- L6 (hallazgo del verificador, corregido) Claves del JSON como regimen/usuario_* pisaban la asociación; ahora el archivo se rechaza con 422.
