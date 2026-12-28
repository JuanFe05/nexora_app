# Notificación SIVIGILA JSON

La página muestra una sola vista consolidada con las pestañas Transacción, Usuarios,
Consultas y Procedimientos. Los indicadores usan `totales` de `GET /datos`; las
filas y columnas de cada tabla proceden de esa misma respuesta. `archivos` conserva
la disponibilidad de cada régimen para programar la próxima consulta al expirar.

«Importar archivos» conserva el diálogo de selección y validación independiente
por régimen. Cada importación y cada fallo que pueda haber dejado datos en el
servidor vuelve a consultar el estado y la vista consolidada.

«Limpiar todo», junto a «Importar archivos», requiere confirmar que se eliminarán
los archivos importados y todos los resultados procesados de ambos regímenes.
«Cancelar» no borra nada. La confirmación envía `DELETE` a la ruta raíz, reinicia
los datos locales y consulta de nuevo sin recargar la página. Durante la limpieza
se bloquean ambas acciones y el cierre de la confirmación; durante el diálogo de
importación no se puede iniciar una limpieza. Los errores de limpieza se muestran
en la confirmación y permiten reintentar.

Las tablas reutilizan `ConsumptionTable`: diez filas iniciales, paginación,
scroll horizontal, conteo real de filas y selección de columnas visibles.
`ExportMenu` exporta la tabla consolidada mediante `GET /export`, con `tabla`,
`formato=csv|xlsx` y parámetros `columnas=id:text` repetidos.

Cada actualización invalida y aborta la consulta anterior. Iniciar una limpieza
invalida las respuestas pendientes antes de enviar el borrado, para impedir que
una respuesta antigua restaure datos eliminados.
