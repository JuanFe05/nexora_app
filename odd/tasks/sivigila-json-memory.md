# Notificación SIVIGILA JSON — fase 5 (orden, indicadores y memoria sin persistencia)

Sobre la fase 4 (`odd/tasks/sivigila-json-layout.md`, commit 2f383d0).

## Specs
- S1 Modal: tarjeta Régimen Contributivo primero (izquierda), Régimen Subsidiado después (derecha). Validaciones, reintentos y estados independientes sin cambios.
- S2 Indicadores en una sola fila de seis columnas, mismo tamaño: Transacciones, Usuarios, Consultas, Procedimientos, Régimen Contributivo, Régimen Subsidiado. Separador de miles en formato colombiano (`es-CO`, p. ej. `1.212`). En pantallas pequeñas se adaptan sin desbordar (rejilla que envuelve).
- S3 Sin persistencia: no guardar JSON ni resultados en archivos temporales, localStorage, sessionStorage, IndexedDB, base de datos ni memoria del servidor entre peticiones. El servidor procesa y responde; no conserva nada.
- S4 Los registros procesados viven solo en el estado de la página mientras el usuario permanece en el apartado. Al navegar a otra sección o recargar, se descartan. Al volver, estado inicial vacío.
- S5 «Limpiar» libera archivos, resultados y contadores del estado de la página (y el duplicado por contenido se recalcula en el navegador).
- S6 Duplicados: el navegador calcula SHA-256 del contenido (`crypto.subtle`) y rechaza un archivo ya cargado en el otro régimen, con el mismo mensaje actual.
- S7 Conservar: validación de estructura, transformación, derivados (`numDocumentoUsuario`, `numDocumentoIdObligado`, `diaAtencion`, `mesAtencion`, `tipoRegimen`, `CUPS_ID_DIA_MES`), orden de columnas, consolidación de ambos regímenes, las cuatro tablas y exportación CSV/XLSX con las mismas reglas.
- S8 Sin reglas de negocio nuevas. Contadores siempre desde filas reales.
- S9 Componentes y estilos TailAdmin actuales.

## Decisiones (revisar)
- Retención para la «siguiente fase» de la fase 1 queda superada por S3–S4: el servidor deja de retener archivos.
- La exportación recibe las filas ya procesadas desde el navegador (POST) y las escribe con los writers compartidos; no consulta almacenamiento.
- La deduplicación entre regímenes pasa al navegador (S6). El backend ya no devuelve 409.
- La expiración de 30 minutos y `GET` de estado del servidor se eliminan.

## Tasks
- T1 backend sin estado: `POST /statistics/administrative/sivigila-json/procesar?regimen=&nombre=` (JSON crudo, 25 MB, validación y reglas actuales) devuelve `{regimen, nombre, tamano, num_factura, num_documento_id_obligado, total_usuarios, tablas}`; `POST /statistics/administrative/sivigila-json/exportar` (JSON: tabla, formato, columnas, filas) reutiliza los writers. Eliminar almacén, expiración, `GET`, `DELETE` y el 409. Permiso y Cache-Control no-store se mantienen. Tests primero. — worker backend
- T2 frontend: estado en la página, sin llamadas de estado ni borrado; orden de tarjetas; seis indicadores; SHA-256 en el navegador; limpieza al desmontar; exportación POST. — worker frontend (después de T1)
- T3 verificación: flujo con SF18124 y contributivo sintético (conteos 2084/17), comprobación de que no hay escritura en disco ni almacén, pruebas y docs.

## Log
- L1 (usuario) «Ajustar el módulo: 1) tarjetas Contributivo primero; 2) seis indicadores en una fila con separadores colombianos; 3) no guardar JSON ni resultados temporal o permanentemente; procesar en memoria; al navegar o recargar eliminar; «Limpiar» libera todo; conservar importación, transformación, consolidación y cuatro tablas.»
