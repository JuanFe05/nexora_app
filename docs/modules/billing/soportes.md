# Envío de Soportes y ruta de almacenamiento

Módulo FACTURACIÓN › Operaciones › **Envío de Soportes** y CONFIGURACIONES › Administración › **Ruta de almacenamiento**.

## Reglas

- La búsqueda de admisiones/transacciones consulta solo PostgreSQL (`billing.admisiones`, `billing.transacciones`).
- Tipos de soporte: `HEV, PDX, CRC, TAP, OPF, LDP, HAM, OTROS`. Solo `OTROS` admite varios archivos.
- Elegibilidad (la valida el backend en cada carga/eliminación): estado de gestión `PENDIENTE` o `DEVUELTO`
  y estado de origen que no contenga «anulad»/«cerrad». `ENTREGADO`, `ANULADO` y `NO_FACTURABLE` no admiten carga.
  Un registro con número de factura no admite **eliminar** soportes.
- Un envío correcto marca el registro `ENTREGADO`, guarda `fecha_entrega_soportes` e `id_usuario_envia`
  (se usará para asignar devoluciones) y escribe en `billing.historial_envios_soportes`.
- Reemplazar un soporte sobrescribe el archivo de forma segura (archivo temporal + renombrado); no hay versionado.
- Si el almacenamiento falla, la API responde error y el registro **no** cambia de estado.

## Estructura en la carpeta de destino (patrones por defecto)

```
<ruta>/<Empresa>/Admisiones/<NumeroAdmision>/HEV_<Numero>.pdf
<ruta>/<Empresa>/Transacciones/<NumeroTransaccion>/OTROS_<Numero>_1.pdf
```

La carpeta se crea en el primer envío. No hay subcarpetas por tipo. La base de datos guarda la ruta **relativa**
a la raíz, de modo que cambiar la raíz no modifica metadatos ni mueve archivos (la migración es una tarea aparte).

## API (`/api/v1/billing`)

| Método | Ruta | Permiso |
| --- | --- | --- |
| GET | `/supports/search?tipo=admision\|transaccion&numero=` | `facturacion.soportes.ver` |
| GET | `/supports/{tipo}/{id}` | `facturacion.soportes.ver` |
| POST | `/supports/{tipo}/{id}/files?soporte=HEV&nombre=` (cuerpo `application/pdf`) | `facturacion.soportes.cargar` |
| GET | `/supports/{tipo}/{id}/files/{soporte_id}` | `facturacion.soportes.ver` |
| DELETE | `/supports/{tipo}/{id}/files/{soporte_id}` | `facturacion.soportes.eliminar` |
| GET | `/storage` | `facturacion.almacenamiento.ver` |
| POST | `/storage/validate` | `facturacion.almacenamiento.gestionar` |
| GET | `/storage/folders?ruta=` (sin `ruta`: recursos autorizados; solo directorios) | `facturacion.almacenamiento.gestionar` |
| PUT | `/storage` | `facturacion.almacenamiento.gestionar` |

Validación de archivos en backend: `Content-Type: application/pdf`, no vacío, firma `%PDF-` y marca `%%EOF`,
límite `NEXORA_BILLING_SUPPORT_MAX_BYTES` (5 MiB por defecto y máximo; se muestra como 5 MB), rechazo de duplicados por SHA-256.

## Almacenamiento físico (módulo `document_storage`)

La ruta de destino **se configura desde NEXORA** (*Ruta de almacenamiento*) y se guarda tal cual en PostgreSQL
(`billing.configuracion_almacenamiento`). Cambiarla no requiere tocar Docker, archivos de entorno ni código; los
siguientes envíos usan la nueva ruta y los archivos existentes no se mueven.

Ejemplo: `\\192.0.0.5\publica\FELIPE\Prueba Estanteria`. Se distinguen cuatro conceptos:

| Concepto | Ejemplo | Dónde vive |
| --- | --- | --- |
| Ruta física configurada | `\\192.0.0.5\publica\FELIPE\Prueba Estanteria` | PostgreSQL (administrador) |
| Recurso compartido SMB | `\\192.0.0.5\publica` | derivado de la ruta |
| Acceso del contenedor | cliente SMB en Python (sin montajes, sin root) | infraestructura |
| Carpeta final | `<ruta>/<Empresa>/Admisiones/<N>/HEV_<N>.pdf` | según los patrones configurados |

El módulo `nexora.document_storage` (puerto `DocumentStore`, adaptadores SMB y sistema de archivos) es reutilizable
por cualquier módulo; Billing solo decide cómo se nombran y organizan sus archivos. El acceso se elige así:

1. Ruta UNC y credenciales SMB configuradas en el servidor → cliente SMB (funciona desde un contenedor Linux).
2. Ruta UNC sin credenciales y backend en Windows → acceso nativo con la cuenta del servicio del backend.
3. Ruta UNC sin credenciales en Linux → se informa «sin configurar»; **nunca** se escribe en el disco local.

`Path()` no se usa para validar UNC (en Linux no las reconoce): la validación es textual.

### Variables de infraestructura

| Variable | Descripción |
| --- | --- |
| `NEXORA_STORAGE_SMB_USERNAME` / `NEXORA_STORAGE_SMB_PASSWORD` / `NEXORA_STORAGE_SMB_DOMAIN` | Credenciales SMB del servicio (solo en el entorno del servidor; el frontend nunca las ve). Usuario con lectura y escritura en el recurso. |
| `NEXORA_STORAGE_SMB_CREDENTIALS` | Opcional, JSON con credenciales **por servidor** para destinos en equipos distintos: `{"192.0.0.90":{"username":"u","password":"p","domain":"PC"}}`. Tiene prioridad sobre las credenciales por defecto. |
| `NEXORA_STORAGE_SMB_TIMEOUT_SECONDS` | Tiempo máximo de conexión (10 por defecto). |
| `NEXORA_STORAGE_ALLOWED_HOSTS` | Opcional, JSON: servidores permitidos, p. ej. `["192.0.0.5"]`. Vacío = cualquiera. |
| `NEXORA_STORAGE_LOCAL_ROOTS` | Opcional, JSON: carpetas locales permitidas (desarrollo). Vacío = solo UNC. |
| `NEXORA_BILLING_SUPPORT_MAX_BYTES` | Tamaño máximo por archivo. |

### Comportamiento

- **Probar conexión** (`POST /storage/validate`) comprueba el recurso, la carpeta y escribe, lee y borra un archivo
  temporal. Estados: `disponible`, `desconectada`, `sin_permisos`, `credenciales`, `recurso_no_existe`,
  `carpeta_no_existe`, `sin_configurar`, `error`. Guardar exige una ruta disponible.
- La carpeta configurada debe existir (no se crea); las subcarpetas del patrón sí se crean en el primer envío.
- El envío escribe primero un archivo temporal y lo renombra. Un archivo con el mismo nombre que NEXORA no
  registró **no se sobrescribe** (409); solo se reemplaza el soporte del mismo tipo ya enviado desde NEXORA.
- Los metadatos y el estado ENTREGADO se registran solo después de confirmar la escritura física. Si el destino
  está desconectado o sin permisos la API responde 503 con el motivo y el registro no cambia.
- Rutas con `..`, separadores dentro de un nombre o caracteres inválidos se rechazan.
- `billing-worker` es la sincronización con el sistema de origen y no interviene en el envío de soportes.
- Un valor guardado por versiones anteriores que no sea una ruta UNC válida (p. ej. `/mnt/...`) no se muestra como
  destino: la pantalla pide configurar una ruta de red.

## Límite de carga: 5 MiB por archivo

- Política única: PDF real (firma `%PDF-` y `%%EOF`), mayor que 0 bytes y hasta `5 * 1024 * 1024` bytes (se muestra como 5 MB). Se aplica en el frontend (`SUPPORT_MAX_BYTES`), en FastAPI (`NEXORA_BILLING_SUPPORT_MAX_BYTES`, tope 5 MiB) y en nginx.
- Cada archivo viaja en su propia petición (cuerpo crudo `application/pdf`, no multipart), por lo que no existe un límite agregado: un envío múltiple son varias peticiones de hasta 5 MiB.
- Causa del error con archivos > 1 MB: `location /api/` de `frontend/nginx.conf.template` no definía `client_max_body_size`, por lo que nginx aplicaba su valor por defecto de 1 MB y respondía 413 con HTML (el cliente lo mostraba como «No se pudo completar la solicitud.»). Ahora las rutas de carga de soportes y correcciones de devoluciones admiten hasta 6 MB de cuerpo (margen para que el backend responda con su mensaje exacto) y devuelven un 413 JSON.
