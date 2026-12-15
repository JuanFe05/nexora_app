import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { formatScheduledTime, formatTimestamp } from "../sync-format";
import type { SyncSchedule } from "../sync-types";

const modeLabels = { INICIAL: "Inicial", INCREMENTAL: "Incremental", RECONCILIACION: "Reconciliación" };
const strategyLabels = { RECONCILIACION_HASH: "Reconciliación por hash", CHANGE_TRACKING: "Change Tracking" };
const resultCounters = [["nuevos", "Nuevos"], ["modificados", "Modificados"], ["sin_cambios", "Sin cambios"], ["eliminados", "Eliminados"], ["errores", "Errores"]] as const;

export function SyncScheduleCard({ schedule, loading, error }: { schedule?: SyncSchedule; loading: boolean; error?: string }) {
  const active = schedule?.estado === "ACTIVA";
  return (
    <Card role="region" aria-labelledby="billing-sync-schedule" size="sm" className="shrink-0 gap-2 text-sm text-gray-700 dark:text-gray-300">
      <h2 id="billing-sync-schedule" className="text-lg font-semibold text-gray-800 dark:text-white/90">Programación automática</h2>
      {loading && <p role="status">Cargando la programación…</p>}
      {error && <p role="alert" className="text-red-700 dark:text-red-300">{error}</p>}
      {schedule && (
        <>
          <dl className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
            <div><dt className="font-medium">Estado</dt><dd className="mt-1"><Badge variant={active ? "success" : "neutral"}>{active ? "Activa" : "Inactiva"}</Badge></dd></div>
            <div><dt className="font-medium">Frecuencia</dt><dd>{schedule.frecuencia === "DIARIA" ? "Diaria" : schedule.frecuencia}</dd></div>
            <div><dt className="font-medium">Próxima ejecución</dt><dd>{schedule.proxima_ejecucion ? formatTimestamp(schedule.proxima_ejecucion) : "No programada"}</dd></div>
            <div><dt className="font-medium">Hora programada</dt><dd>{formatScheduledTime(schedule.hora_programada)}</dd></div>
            <div><dt className="font-medium">Zona horaria</dt><dd>{schedule.zona_horaria}</dd></div>
            <div><dt className="font-medium">Tipo de sincronización</dt><dd>{modeLabels[schedule.tipo_sincronizacion]}</dd></div>
            <div><dt className="font-medium">Estrategia de detección</dt><dd>{strategyLabels[schedule.estrategia_deteccion]}</dd></div>
            <div><dt className="font-medium">Última ejecución exitosa</dt><dd>{schedule.ultima_ejecucion_exitosa ? formatTimestamp(schedule.ultima_ejecucion_exitosa) : "Sin ejecuciones exitosas"}</dd></div>
          </dl>
          <h3 className="font-medium">Último resultado exitoso</h3>
          {!schedule.ultimo_resultado && <p className="text-xs text-gray-500 dark:text-gray-400">Aún no hay resultados de una ejecución exitosa.</p>}
          <dl className="grid grid-cols-2 gap-4 md:grid-cols-5">
            {resultCounters.map(([field, label]) => <div key={field}><dt className="font-medium">{label}</dt><dd>{schedule.ultimo_resultado?.[field] ?? "—"}</dd></div>)}
          </dl>
        </>
      )}
    </Card>
  );
}
