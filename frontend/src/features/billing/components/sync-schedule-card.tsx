import { formatScheduledTime, formatTimestamp } from "../sync-format";
import type { SyncSchedule } from "../sync-types";

export function SyncScheduleCard({ schedule, loading, error }: { schedule?: SyncSchedule; loading: boolean; error?: string }) {
  const active = schedule?.estado === "ACTIVA";
  return (
    <section aria-labelledby="billing-sync-schedule" className="shrink-0 space-y-2 rounded-2xl border border-gray-200 bg-white p-4 text-sm text-gray-700 dark:border-gray-800 dark:bg-white/3 dark:text-gray-300">
      <h2 id="billing-sync-schedule" className="text-lg font-semibold text-gray-800 dark:text-white/90">Programación automática</h2>
      {loading && <p role="status">Cargando la programación…</p>}
      {error && <p role="alert" className="text-red-700 dark:text-red-300">{error}</p>}
      {schedule && (
        <>
          <dl className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
            <div>
              <dt className="font-medium">Estado</dt>
              <dd className={`mt-1 inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${active
                ? "bg-green-50 text-green-800 dark:bg-green-500/15 dark:text-green-300"
                : "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-200"}`}>{active ? "Activa" : "Inactiva"}</dd>
            </div>
            <div><dt className="font-medium">Frecuencia</dt><dd>{schedule.frecuencia === "DIARIA" ? "Diaria" : schedule.frecuencia}</dd></div>
            <div><dt className="font-medium">Próxima ejecución</dt><dd>{formatTimestamp(schedule.proxima_ejecucion)}</dd></div>
            <div><dt className="font-medium">Hora programada</dt><dd>{formatScheduledTime(schedule.hora_programada)}</dd></div>
            <div><dt className="font-medium">Zona horaria</dt><dd>{schedule.zona_horaria}</dd></div>
          </dl>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            La ventana automática vuelve a consultar {schedule.dias_solapamiento} {schedule.dias_solapamiento === 1 ? "día" : "días"} de solapamiento para detectar cambios tardíos.
          </p>
        </>
      )}
    </section>
  );
}
