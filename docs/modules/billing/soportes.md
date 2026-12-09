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

## Estructura en el NAS

```
<raíz>/Facturacion/<Empresa>/Admisiones/<NumeroAdmision>/HEV_<Numero>.pdf
<raíz>/Facturacion/<Empresa>/Transacciones/<NumeroTransaccion>/OTROS_<Numero>_1.pdf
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
límite `NEXORA_BILLING_SUPPORT_MAX_BYTES` (20 MB por defecto), rechazo de duplicados por SHA-256.

## Configuración del servidor

| Variable | Descripción |
| --- | --- |
| `NEXORA_BILLING_STORAGE_ALLOWED_ROOTS` | JSON con las raíces autorizadas, p. ej. `["/mnt/nexora-facturacion"]`. Sin valores el almacenamiento queda deshabilitado. |
| `NEXORA_BILLING_STORAGE_DEFAULT_ROOT` | Raíz inicial mientras no exista configuración guardada. |
| `NEXORA_BILLING_SUPPORT_MAX_BYTES` | Tamaño máximo por archivo. |

La ruta guardada desde la pantalla debe ser absoluta, sin `..` y estar dentro de una raíz autorizada; el directorio
debe existir y permitir lectura y escritura. Cada cambio queda en `billing.configuracion_almacenamiento_auditoria`.
El contenedor de la API debe tener montado el NAS en esa ruta.

## Recurso compartido en otro PC de la red (SMB)

Hay tres responsabilidades separadas:

1. **Conexión al recurso compartido (servidor):** el recurso (`\\PC-ARCHIVOS\Almacenamiento`) se monta en el
   servidor y ese punto de montaje se registra en `NEXORA_BILLING_STORAGE_ALLOWED_ROOTS`. Con Docker, el
   `docker-compose.yml` monta `NEXORA_STORAGE_SOURCE` (por defecto `./data/storage`) en `/mnt/nexora-storage`,
   que ya es la raíz autorizada por defecto. Para montar el recurso por SMB directamente use
   `docker compose -f docker-compose.yml -f docker-compose.smb.yml up -d` con `NEXORA_SMB_HOST`,
   `NEXORA_SMB_SHARE`, `NEXORA_SMB_USER` y `NEXORA_SMB_PASSWORD` en el archivo de entorno del servidor.
   Las credenciales SMB nunca pasan por NEXORA ni por React.
2. **Carpeta de destino (NEXORA):** el administrador la elige en *Ruta de almacenamiento* con el explorador de
   carpetas (consulta `/storage/folders`); no requiere variables de entorno ni reconstruir React.
3. **Almacenamiento físico (backend):** escribe los PDF en la carpeta guardada.

El mensaje «El servidor no tiene raíces de almacenamiento autorizadas» aparece cuando
`NEXORA_BILLING_STORAGE_ALLOWED_ROOTS` está vacío (sin montaje autorizado en el servidor): no se elimina la
restricción; hay que autorizar el recurso compartido en el servidor. Las rutas fuera de las raíces, con `..` o
que escapen por enlaces simbólicos se rechazan.
