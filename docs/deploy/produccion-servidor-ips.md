# Despliegue productivo de NEXORA en el servidor local de la IPS

Guía técnica basada en los archivos reales del proyecto: `docker-compose.yml`, `backend/Dockerfile`, `frontend/Dockerfile`, `frontend/nginx.conf.template`, `backend/pyproject.toml`, `backend/src/nexora/document_storage/infrastructure/smb_ops.py` y `data_ips/configuracion-ruta-almacenamiento-smb.md`. Las plantillas `.env*` y los valores reales de configuración no se incluyeron en esta guía a propósito; cada valor de secreto se define en el servidor.

## 0. Lo que hay que corregir antes de empezar

1. **Docker Desktop no es la opción correcta para Windows Server.** Docker Desktop está pensado para estaciones de trabajo Windows 10/11. Antes de decidir, confirmá en la documentación oficial de Docker la compatibilidad vigente de Windows Server. La alternativa recomendada es **Docker Engine dentro de una máquina virtual Linux** en Hyper-V (Ubuntu Server LTS o Debian), porque las imágenes de NEXORA son Linux. Los contenedores Windows no sirven aquí.
2. **Hay dos bases de datos.** PostgreSQL 17 (contenedor, datos de NEXORA) y SQL Server de la IPS (fuente **externa, solo lectura**, variables `NEXORA_MSSQL_*`). SQL Server no va en contenedores de NEXORA.
3. **La cuenta SMB de `data_ips` es de desarrollo.** La guía actual crea `nexora_svc` dentro de `Administrators` y comparte `C:\...\Prueba`. Para producción debe ser una cuenta sin privilegios de administrador (ver sección 6).
4. **`docker-compose.yml` publica puertos de base de datos.** Por defecto publica PostgreSQL (`45336`), la API (`45335`) y el frontend (`45334`). En producción solo debe quedar publicado el proxy HTTPS.

## 1. Preparar Windows Server

- Actualizaciones de Windows y del firmware al día; ventana de mantenimiento fija.
- Rol **Hyper-V** instalado. Una VM Linux dedicada (p. ej. 4 vCPU, 8–16 GB RAM, disco de sistema separado del de datos).
- En la VM: Docker Engine y el plugin `docker compose` desde los repositorios oficiales de Docker; el servicio `docker` arranca solo (`systemctl enable docker`).
- Dimensionamiento inicial: PostgreSQL necesita disco rápido (SSD) para `postgres-data`; el backend tiene `API_WORKERS=1` por defecto.
- Servidor sincronizado con NTP interno (los tokens JWT y las sesiones dependen del reloj).

## 2. Construir y desplegar con Docker Compose

Directorio de despliegue en la VM, con el repositorio clonado en una versión etiquetada (no `main` sin revisar):

```bash
cd /srv/nexora
git fetch --tags && git checkout <version-etiquetada>
# Definir las variables de entorno en un archivo .env con permisos restringidos (ver sección 5).
docker compose build
docker compose up -d
docker compose ps
```

Orden real de arranque (definido en `docker-compose.yml`):

1. `postgres` — healthcheck con `pg_isready`.
2. `migrate` — ejecuta `alembic upgrade head` y termina con éxito; la API no arranca si falla.
3. `api` — `uvicorn` en el puerto 8000 del contenedor; healthcheck contra `/health`.
4. `billing-worker` — sincronización programada; `stop_grace_period` de 15 minutos para no cortar una sincronización.
5. `frontend` — Nginx sin privilegios en 8080; proxy `/api` hacia `http://api:8000`.

Servicios que **no** deben ir en producción: `postgres-test` (perfil `test`) y `frontend-dev` (perfil `dev`). No se levantan si no se pide el perfil.

## 3. PostgreSQL: persistencia, volúmenes y copias de seguridad

- El volumen nombrado `nexora-postgres-data` vive dentro de Docker. Para copias y migración, documentá su ubicación (`docker volume inspect nexora-postgres-data`) y no lo borres con `docker compose down -v`.
- **Publicación:** quitá `45336` del host o dejalo en `127.0.0.1` (`POSTGRES_HOST_PORT=127.0.0.1:45336`). Nadie de la red debe conectarse directo a la base.
- **Copias diarias** con `pg_dump` en formato personalizado, desde el contenedor, a un disco distinto del de datos:

```bash
docker exec nexora-postgres pg_dump -U nexora -d nexora -Fc > /srv/backups/nexora/nexora_$(date +%F_%H%M).dump
```

- Retención: 14 diarias y 12 mensuales, con copia fuera del servidor (otro equipo o NAS).
- **Prueba de restauración mensual** en un contenedor temporal, no sobre producción. Una copia no probada no cuenta.
- Antes de cada actualización: copia completa verificada (sección 9).

## 4. Almacenamiento documental (SMB/CIFS) y carpeta `data_ips`

- **NEXORA no monta el recurso.** `smb_ops.py` usa `smbprotocol` (cliente SMB en Python). El contenedor de la API se conecta por TCP al puerto **445** del servidor de archivos; no hace falta `mount cifs` en la VM.
- La ruta UNC (`\\servidor\recurso`) se configura desde NEXORA y se guarda en PostgreSQL. Las credenciales SMB viajan solo por variables de entorno del backend (`NEXORA_STORAGE_SMB_*`), nunca al frontend.
- El servidor de archivos debe ser el host de la carpeta (no el `C$` administrativo).
- **Carpeta de soportes:** en un equipo Windows dedicado o en el NAS de la IPS; con cuota, antivirus excluido solo para la ruta de trabajo si el fabricante lo recomienda, y copias propias.
- **`data_ips/`:** el billing-worker la monta en solo lectura (`./data_ips:/app/data_ips:ro`). Contiene la configuración SMB de referencia y archivos de consulta SQL; no almacena datos de pacientes del JSON de SIVIGILA. Mantenelo fuera de git (ya está ignorada).

## 5. Variables de entorno, secretos y redes

- **Un solo archivo `.env` en la VM**, con permisos solo para la cuenta que ejecuta Docker (`chmod 600 .env`). Nunca en el repositorio (`.gitignore` lo excluye).
- Variables obligatorias que compose exige: `POSTGRES_PASSWORD`, `NEXORA_JWT_SECRET`. Generalas con 32+ bytes aleatorios y guardalas en el gestor de secretos de la IPS.
- Credenciales de SQL Server: `NEXORA_MSSQL_HOST`, `NEXORA_MSSQL_DATABASE`, `NEXORA_MSSQL_USER`, `NEXORA_MSSQL_PASSWORD`. El usuario debe ser de **solo lectura** sobre las vistas que usa NEXORA. `NEXORA_MSSQL_TRUST_SERVER_CERTIFICATE` debe quedar en `false` con un certificado válido del servidor SQL.
- **Bootstrap del administrador:** `NEXORA_BOOTSTRAP_ADMIN_*` solo sirve para la primera puesta en marcha. Después de iniciar sesión, quitá la contraseña del `.env` y reiniciá.
- `NEXORA_ENVIRONMENT=production` (no `development`). `NEXORA_ALLOWED_ORIGINS` debe listar solo el dominio interno con HTTPS.
- Red interna: el compose crea la red `nexora` (bridge). Solo `frontend` y el proxy de la VM tocan la red externa; `api`, `postgres` y `billing-worker` no deben publicarse.
- Puerto de SQL Server y de SMB: alcanzables desde la VM por la red interna, no desde los equipos de los usuarios.

## 6. Publicación para la red local

- El frontend escucha en HTTP 8080 dentro del contenedor y compose lo publica en `FRONTEND_HOST_PORT` (por defecto 45334).
- **Recomendado:** un proxy inverso con TLS en el host (Caddy, nginx o IIS con ARR) que escuche en **443** y reenvíe a `http://<VM>:45334`. El frontend ya resuelve `/api` hacia la API, así que el proxy solo termina TLS.
- Cookies y CORS: `NEXORA_COOKIE_SAMESITE`, `NEXORA_COOKIE_DOMAIN` y `NEXORA_ALLOWED_ORIGINS` deben coincidir con el dominio HTTPS. Verificá el atributo `Secure` de las cookies en la respuesta real; no lo di por supuesto.
- Límites de carga: el frontend ya acepta 25 MB en ANNAR, Ser Laboral y SIVIGILA JSON (`procesar` y `exportar`); el proxy externo debe tener el mismo límite (`client_max_body_size` o equivalente), o los archivos grandes fallan igual que ocurrió con nginx.

## 7. Dominio interno, HTTPS y certificados

- **DNS interno:** registro A en el DNS de la IPS (o en AD DNS) para `nexora.<dominio-interno>` apuntando a la IP del proxy. Nada de dominios públicos.
- **Certificado:** sin Internet, no sirve Let's Encrypt. Opciones: una **CA interna** (AD CS) que emita el certificado del servidor, o una CA propia de la IPS. Instalar la CA raíz en los equipos de la red por GPO.
- Certificado con SAN del nombre interno, renovación anotada en el calendario (vencimiento en 1–2 años según política).
- TLS 1.2 mínimo; desactivar protocolos antiguos en el proxy.

## 8. Reinicios, monitoreo, registros y recuperación

- **Reinicios:** `RESTART_POLICY` vale `unless-stopped` por defecto; `docker` arranca con el sistema. Configurá la VM para iniciar sola tras un corte de luz (UPS recomendado).
- **Healthchecks ya definidos:** `postgres`, `api` (`/health`), `billing-worker` y `frontend`. Usá `docker compose ps` o un script que alerte si algún servicio no está `healthy`.
- **Registros:** los contenedores usan el driver `json-file` por defecto, sin límite de tamaño. Agregá `logging: { driver: json-file, options: { max-size: "10m", max-file: "5" } }` a cada servicio o configurá el daemon para que no llenen el disco.
- **Monitoreo mínimo:** espacio libre en disco (datos de Postgres y carpeta de backups), estado de salud de contenedores, un chequeo HTTP periódico al frontend y a `/health`. Un monitor de la red local (Zabbix, Uptime Kuma o similar) es suficiente.
- **Recuperación:** el procedimiento de restauración de la sección 3 debe estar escrito y probado. En caso de falla del disco de datos: restaurar el último `.dump` en un volumen nuevo y levantar `postgres`, `migrate` y `api`.

## 9. Actualizaciones sin perder información

1. Leer las notas de versión y revisar si hay migraciones nuevas (`backend/src/nexora/migrations/versions/`).
2. **Copia completa** de PostgreSQL verificada (sección 3) y copia de `.env`.
3. Anotar la versión actual (`NEXORA_IMAGE_TAG`) para poder volver atrás.
4. `git checkout <nueva-version>` y `NEXORA_IMAGE_TAG=<nueva-version> docker compose build`.
5. `docker compose up -d`. Compose ejecuta `migrate` antes de la API; si falla, la API no arranca y el servicio anterior no se toca.
6. Verificar `/health`, iniciar sesión y revisar un informe.
7. Si algo falla: volver a la versión anterior con `NEXORA_IMAGE_TAG=<version-anterior>`. Las migraciones de base de datos **no** se revierten solas; si la nueva versión migró el esquema, la restauración es desde la copia del paso 2.

Interrupción esperada: pocos segundos de reinicio de la API y el frontend. El billing-worker espera hasta 15 minutos antes de detenerse, así que conviene actualizar fuera del horario de sincronización (06:00 por defecto).

Nota: la importación de SIVIGILA JSON no guarda datos en el servidor (fase 5). Reiniciar la API no pierde información de esa pantalla; el usuario la vuelve a procesar.

## 10. Puertos y reglas de firewall en Windows Server

Desde la perspectiva del servidor Windows (que aloja Hyper-V y la VM):

| Dirección | Puerto | Origen → destino | Motivo |
|---|---|---|---|
| Entrada | 443/TCP | red local → proxy | HTTPS de los usuarios |
| Entrada | 3389/TCP | solo administradores → servidor | RDP, restringido por IP |
| Salida | 1433/TCP | VM NEXORA → SQL Server | Fuente de solo lectura |
| Salida | 445/TCP | VM NEXORA → servidor de archivos | SMB para soportes |
| Salida | 53, 123 | VM → DNS/NTP interno | Resolución y reloj |

Ningún otro puerto debe abrirse. En la VM Linux, `ufw` o `nftables` solo deben permitir el 443 desde la red local y el 22 desde administradores; **no** publicar 45334, 45335 ni 45336 a la red si hay proxy.

Reglas de seguridad adicionales:
- Cuenta SMB sin privilegios de administrador, con permiso de modificación solo sobre la carpeta de soportes (`icacls` con herencia limitada).
- SMB con cifrado obligatorio (SMB 3) en el recurso compartido cuando el servidor lo soporte.
- Auditoría de acceso en la carpeta de soportes.
- Actualizaciones de seguridad de Windows y de la VM Linux con ventana fija.
- Usuario de Docker en la VM distinto del administrador de Windows; los contenedores corren sin root (ya definido en los Dockerfiles).

## 11. Qué corre en contenedores y qué queda en Windows Server

| Componente | Dónde | Motivo |
|---|---|---|
| PostgreSQL 17 | Contenedor | Persistencia en volumen nombrado, respaldos con `pg_dump` |
| API (FastAPI) | Contenedor | Imagen reproducible con `uv.lock` |
| billing-worker | Contenedor | Mismo código y variables que la API |
| Migraciones | Contenedor (`migrate`) | Ejecución única antes de la API |
| Frontend (Nginx) | Contenedor | Archivos estáticos sin privilegios |
| Proxy TLS | Host (VM o Windows) | Certificado, puerto 443 y límites de carga |
| SQL Server de la IPS | Host (ya existente) | Base institucional, no se contenedoriza |
| Carpeta de soportes | Windows o NAS | Accedida por SMB; quien la gestiona es la IPS |
| DNS, NTP, AD CS | Infraestructura de la IPS | Resolución, reloj y certificados internos |

## Pendientes que requieren decisión de la IPS

- Confirmar la compatibilidad de Docker en Windows Server y aprobar la VM Linux.
- Definir quién administra la cuenta SMB, el DNS interno y la CA.
- Acordar el RPO/RTO (cuántas horas de datos se pueden perder y cuánto puede tardar la restauración).
- Confirmar con los fabricantes el tamaño de la carpeta de soportes y su antivirus.
