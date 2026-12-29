# Validación JSON

Módulo sin estado en el servidor. «Importar archivos» conserva la validación,
SHA-256, detección de duplicados entre regímenes y diálogo independiente por archivo.
POST /statistics/administrative/sivigila-json/procesar produce las tablas; el navegador
guarda junto a ellas el documento JSON original, sin modificarlo.

Debajo del encabezado se reutiliza ReportFilters de Notificación
SIVIGILA: Fecha inicial, Fecha final, Sede, Empresa y Línea de Producto, con las
mismas validaciones. Los catálogos usan /sivigila-json/filters/sites,
companies y product-lines. Consultar está deshabilitado hasta importar archivos y elegir ambas fechas.

Consultar envía POST /sivigila-json/conciliar con fechas e ids de filtros en la URL
y {archivos: [{regimen, nombre, documento}]} en el cuerpo. Cada solicitud parte
de los originales. Hay estado de carga, cancelación y error con Reintentar.
Un único «Limpiar», junto a «Importar archivos» y «Consultar», borra archivos,
hashes, originales, filtros, conciliación y resultados, sin confirmación.
Una nueva importación invalida la conciliación anterior.

Se mantienen los indicadores y las pestañas Transacción, Usuarios, Consultas y
Procedimientos. La conciliación agrega seis indicadores y un detalle con estado
(StatusBadge), identificación y códigos anterior/nuevo. ConsumptionTable conserva
paginación, selección de columnas y scroll. Solo estado actualizado cambia
codPrestador en Consultas/Procedimientos, usando regimen, tipo y fila del contrato.
La exportación CSV/XLSX de tablas sigue usando POST /sivigila-json/exportar.

Cada régimen importado puede descargar su JSON conciliado mediante downloadBlob.
Se clona el original y solo se aplica codPrestador en
usuarios[usuario_indice].servicios[tipo][servicio_indice] para estado actualizado.
Los ambiguos, sin coincidencia y sede no configurada permanecen intactos; no se
modifican identificadores ni otros apartados. Nombre: original-conciliado.json.
Se conserva el orden de propiedades del documento parseado, no el espaciado textual.

Pruebas con API simulada: filtros y validaciones, cuerpo/parámetros, resultados,
tabs, descarga, integridad del original, idempotencia, errores y ausencia de archivos.
