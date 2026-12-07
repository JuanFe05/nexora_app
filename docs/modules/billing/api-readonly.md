# API de consulta de Facturación

Las rutas están bajo el prefijo configurado de la API (por defecto, `/api/v1`).
Exigen un token Bearer y los permisos efectivos de IAM. Por defecto, solo el rol
`ADMINISTRADOR` recibe estos permisos; `facturacion.sync.manual` no habilita la lectura.

| Método y ruta | Permiso |
| --- | --- |
| `GET /billing/catalogs/{catalog}` | `facturacion.catalogos.ver` |
| `GET /billing/sync/runs` | `facturacion.sincronizacion.ver` |

Catálogos: `empresas`, `pacientes`, `tipos-empresas`, `tipos-documentos`, `sexos` y
`estados-origen`. Un catálogo desconocido responde con 404. La búsqueda opcional
`q` busca coincidencias parciales sin distinguir mayúsculas en el nombre o NIT
de la empresa, o en el número de documento, nombres o apellidos del paciente.
En los demás catálogos se ignora.

Ambos endpoints usan `limit` (1–200; por defecto 50) y `offset` (mínimo 0; por
defecto 0) y devuelven `{ "items": [], "total": 0, "limit": 50, "offset": 0 }` para
una consulta sin resultados con los parámetros por defecto. `total` cuenta todos
los resultados del filtro antes de paginar. Las fechas se devuelven en ISO 8601.

Las empresas se ordenan por nombre, los pacientes por primer apellido, primer nombre y
número de documento, y los demás catálogos por descripción o nombre. El historial se
ordena de más reciente a más antiguo por `iniciada_en`. Todos desempatan por ID.

Los endpoints solo consultan el esquema `billing` de PostgreSQL: no modifican
datos de facturación, ejecutan sincronizaciones ni consultan SQL Server.
