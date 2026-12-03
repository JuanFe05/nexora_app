# Benchmark de Gestión Administrativa (T7 / S9)

Herramienta independiente, solo biblioteca estándar. No conecta directamente a SQL Server:
el backend en ejecución debe estar conectado a la base real y el usuario debe tener los
siete permisos administrativos. No modifica datos de informes. El login crea una sesión.
`--base-url` incluye el prefijo API configurado (normalmente `/api/v1`). Usar HTTPS fuera
de localhost. No se guardan credenciales, tokens ni filas: solo métricas, hashes y errores.
Los mensajes de error pueden contener información sensible; proteger los JSON y no subirlos
al repositorio. Preferir variables de entorno a contraseñas en argumentos/historial.

## Antes y después (PowerShell desde la raíz)

Guardar una copia del benchmark fuera del checkout: el commit anterior puede no contenerlo.
Elegir un commit anterior real para `$OldCommit`. El siguiente procedimiento usa un checkout
separado y conserva los cambios actuales; no requiere `git stash`. No ejecutar el backend
anterior y el actual simultáneamente contra el mismo puerto.

```powershell
$Bench = Join-Path $env:TEMP 'nexora-benchmark.py'
Copy-Item backend/scripts/benchmark_administrative_reports.py $Bench
$Python = (Resolve-Path backend/.venv/Scripts/python.exe).Path
$Before = Join-Path $env:TEMP 'nexora-before.json'
$After = Join-Path $env:TEMP 'nexora-after.json'
$OldCommit = Read-Host 'Commit anterior a las optimizaciones'
$OldTree = Join-Path (Split-Path (Get-Location) -Parent) 'nexora-app-before-benchmark'
git worktree add --detach $OldTree $OldCommit
$env:NEXORA_BENCH_USER = Read-Host 'Usuario con permisos de informes'
$Secret = Read-Host 'Contraseña' -AsSecureString
$env:NEXORA_BENCH_PASSWORD = [System.Net.NetworkCredential]::new('', $Secret).Password
$Periods = @('mes:2025-01-01:2025-01-31', 'trimestre:2025-01-01:2025-03-31', 'trece-meses:2024-01-01:2025-01-31')
# Iniciar el backend del checkout $OldTree según el despliegue habitual, con la base real.
& $Python $Bench run --base-url http://127.0.0.1:8000/api/v1 --periods $Periods --repeat 4 --include-export --output $Before
# Detener el backend anterior; iniciar el backend actual con la MISMA configuración/base.
& $Python $Bench run --base-url http://127.0.0.1:8000/api/v1 --periods $Periods --repeat 4 --include-export --output $After
& $Python $Bench compare $Before $After
Remove-Item Env:NEXORA_BENCH_PASSWORD
```

El arranque del backend depende de la configuración local: no se automatiza ni se cambian
integraciones, migraciones o dependencias. No ejecutar cambios/DDL entre mediciones. Registrar
los dos commits, configuración, carga concurrente y estado de cachés junto al reporte final.
Para fechas diferentes editar `$Periods` **una sola vez** antes de ambas ejecuciones. Por
defecto se usan exactamente esos tres períodos fijos (inclusive), nunca fechas relativas.

Ejemplo de medición selectiva sin exportación:

```powershell
& backend/.venv/Scripts/python.exe backend/scripts/benchmark_administrative_reports.py run --base-url http://127.0.0.1:8000/api/v1 --reports general-consumption lab-consumption --periods mes:2025-01-01:2025-01-31 --repeat 3 --timeout 600 --output "$env:TEMP/nexora-selectivo.json"
```

## Qué se mide

- Los siete identificadores están en `run --help`; por defecto se ejecutan todos,
  secuencialmente. Filtros de sedes/empresas/líneas omitidos = todas, búsqueda vacía.
- Consultas: `GET /statistics/administrative/<informe>` con `fecha_inicial` y
  `fecha_final`. Facturación, Incapacidades (`disability-management`) y Secretaría
  (`management-secretariat/detailed-invoices`) usan `limit=50&offset=0`, como una página
  inicial del frontend. **Su hash no prueba equivalencia de páginas no consultadas**.
- Exportaciones: `GET .../export`, `formato=csv`, todas las columnas públicas repetidas
  como `columnas=id:tipo`; Secretaría usa solo `id`. No se cargan archivos Ser Laboral
  ni ANNAR. SIVIGILA usa `POST .../export/xlsx` con el resultado completo de la consulta,
  exactamente como el frontend; no tiene exportación CSV.
- Laboratorio devuelve ZIP con dos CSV al pedir CSV. El hash es del archivo ZIP recibido.
  ZIP/XLSX pueden incluir timestamps/metadatos: un hash binario diferente **no demuestra**
  diferencias en las filas; verificar contenido aparte. Los CSV simples sí se comparan byte a byte.
- `--repeat N` es total: primera muestra `cold`, siguientes `warm`. “Fría” solo significa
  primera solicitud observada de esa combinación: no se vacían cachés de aplicación o SQL,
  ni se reinicia el servidor automáticamente. Exportación ocurre después de cada consulta
  y puede reutilizar su caché; no representa una exportación en frío aislada.
- `seconds` mide solicitud hasta EOF; `bytes` cuenta bytes recibidos. Export añade
  `time_to_last_byte_seconds`. El hash consult es SHA-256 del JSON canónico (claves
  ordenadas, UTF-8, sin espacios; conserva orden de arrays). `row_count` indica filas
  devueltas cuando es inequívoco; `table_row_counts` lista tamaños de tablas y
  `total_count` conserva `X-Total-Count` cuando existe.
- HTTP 4xx/5xx, cuerpos de error, JSON inválido y fallos de transporte se registran y
  se continúa. `status=null` significa que no llegaron cabeceras; bytes parciales no
  reciben hash. `--timeout` limita operaciones de socket, no el tiempo total de un flujo
  que sigue entregando datos. Si expira la sesión se registran 401: repetir con menos
  informes/períodos, sin compararlos como éxitos. Fallo de login deja muestras fallidas,
  sin repetir login ni guardar su respuesta.
- El JSON se actualiza tras cada iteración. `run` sale 1 si hubo fallos, 0 en éxito.
  `compare` no usa red: muestra speedup = mediana antes / mediana después, separado por
  informe, nombre/fechas de período, operación y fase. Ignora tiempos fallidos y muestra
  su cantidad; faltantes/sin éxitos son N/D. Hashes iguales exige un único hash idéntico
  en todas las muestras exitosas de ambos lados. No interpreta N/D como equivalencia.

## Verificación local sin red

```powershell
& backend/.venv/Scripts/python.exe -m pytest backend/tests/unit/test_benchmark_compare.py -q -p no:cacheprovider
& backend/.venv/Scripts/python.exe -m ruff check --no-cache backend/scripts/benchmark_administrative_reports.py backend/tests/unit/test_benchmark_compare.py
```

Estos tests no prueban tiempos ni equivalencia sobre la base real. S9 requiere completar
el informe antes/después con las mediciones reales y el diagnóstico L2; el script no
inventa esos resultados.
