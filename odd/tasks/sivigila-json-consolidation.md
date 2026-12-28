# Notificación SIVIGILA JSON — fase 3 (consolidación y campos derivados)

Sobre la fase 2 (`odd/tasks/sivigila-json-processing.md`, commits hasta afbee45).

## Specs
- S1 Eliminar las pestañas Régimen Subsidiado / Régimen Contributivo. Las cuatro pestañas (Transacción, Usuarios, Consultas, Procedimientos) muestran los registros de ambos regímenes.
- S2 Contadores = suma de registros de ambos regímenes, por tabla.
- S3 Cada registro conserva `tipoRegimen` con valor `Subsidiado` o `Contributivo`, y `archivoOrigen` con el nombre del archivo importado (trazabilidad).
- S4 Botón «Limpiar todo» junto a «Importar archivos». Abre modal de confirmación (estilo destructivo de TailAdmin) que advierte que se eliminan los archivos importados y todos los resultados de ambos regímenes. Cancelar o confirmar. Al confirmar: borra datos, contadores, tablas y estados, sin recargar.
- S5 Campos derivados en Consultas y Procedimientos:
  - `numDocumentoUsuario` = `usuarios[].numDocumentoIdentificacion` del usuario padre.
  - `numDocumentoIdObligado` = `numDocumentoIdObligado` del objeto principal.
  - `diaAtencion` = día (dos dígitos) de `fechaInicioAtencion` (formato `AAAA-MM-DD HH:MM`).
  - `mesAtencion` = nombre del mes, con `month_name` del dominio de Facturación (mayúsculas, p. ej. `ENERO`).
  - `tipoRegimen` = régimen del archivo (S3).
  - `CUPS_ID_DIA_MES` = concatenación sin separador: `codConsulta + numDocumentoUsuario + diaAtencion + mesAtencion` en Consultas; `codProcedimiento + numDocumentoUsuario + diaAtencion + mesAtencion` en Procedimientos.
- S6 Prohibido usar `numDocumentoIdentificacion` del servicio como sustituto de `numDocumentoUsuario`.
- S7 Tablas: 10 registros por defecto, paginación, scroll horizontal, columnas visibles, exportación de la vista consolidada, conteos reales.
- S8 Importar un régimen no elimina registros del otro. Reimportar un régimen reemplaza solo sus registros.
- S9 Valores originales sin alteración (códigos, identificaciones, valores). Los derivados son columnas nuevas.
- S10 Mantener la arquitectura de NEXORA, la importación existente, la validación, el 409 por duplicado, la expiración de 30 min por régimen y los componentes TailAdmin.
- S11 Claves reservadas: el JSON de origen no puede usar `tipoRegimen`, `archivoOrigen`, `numDocumentoUsuario`, `numDocumentoIdObligado`, `diaAtencion`, `mesAtencion` ni `CUPS_ID_DIA_MES` (422, como hoy con `regimen`).

## Tasks
- T1 S3,S5,S6,S8,S9,S10,S11 backend: aplanado con derivados y `tipoRegimen`/`archivoOrigen`; API consolidada (`GET /datos`, `GET /export`), `DELETE` para limpiar todo; tests primero. — worker backend
- T2 S1,S2,S4,S7,S10 frontend: pestañas únicas, contadores sumados, «Limpiar todo» con modal destructivo; usar la API consolidada; tests primero. — worker frontend (después de T1)
- T3 verificación con SF18124 (conteos esperados 1/404/457/1222 por tabla; derivados de una fila de muestra comprobados por regla; no imprimir valores de pacientes), docs, revisión.

## Decisiones tomadas por el agente (revisar)
- Los derivados solo se agregan a Consultas y Procedimientos (como pide S5). Usuarios y Transacción solo reciben `tipoRegimen` y `archivoOrigen`.
- `usuario_numDocumentoIdentificacion` se reemplaza por `numDocumentoUsuario`. `usuario_consecutivo` y `usuario_tipoDocumentoIdentificacion` se conservan.
- Mes en mayúsculas (`ENERO`) para coincidir con Facturación; si el usuario prefiere `Enero`, es un cambio de una línea.

## Log
- L1 (usuario) «Ajustar el funcionamiento del módulo «Notificación SIVIGILA JSON»: 1) unificar información en cuatro pestañas con tipoRegimen; 2) botón «Limpiar todo» con confirmación destructiva; 3) campos derivados numDocumentoUsuario, numDocumentoIdObligado, diaAtencion, mesAtencion, tipoRegimen, CUPS_ID_DIA_MES; 4) tablas consolidadas con 10 filas, paginación, scroll, columnas, exportación y conteos reales. Importante: no eliminar registros de un régimen al importar el otro.»
- L2 (usuario, fase anterior) «Primero sin derivados» queda superado por esta definición.
