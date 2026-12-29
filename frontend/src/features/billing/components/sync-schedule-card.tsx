import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { CalendarIcon, CheckIcon } from "@/icons";
import { formatScheduledTime, formatTimestamp } from "../sync-format";
import type { SyncSchedule } from "../sync-types";

const modeLabels = { INICIAL: "Inicial", INCREMENTAL: "Incremental", RECONCILIACION: "Reconciliación" };
const strategyLabels = { RECONCILIACION_HASH: "Reconciliación por hash", CHANGE_TRACKING: "Change Tracking" };

function InfoCard({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-start gap-3 rounded-xl border border-gray-200 bg-gray-50 p-4 dark:border-gray-800 dark:bg-white/2">
      <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-500 dark:bg-brand-500/15 dark:text-brand-400">
        {icon}
      </span>
      <div className="min-w-0">
        <p className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">{label}</p>
        <div className="mt-1 truncate text-sm font-semibold text-gray-800 dark:text-white/90">{children}</div>
      </div>
    </div>
  );
}

export function SyncScheduleCard({ schedule, loading, error }: { schedule?: SyncSchedule; loading: boolean; error?: string }) {
  const active = schedule?.estado === "ACTIVA";
  return (
    <Card role="region" aria-labelledby="billing-sync-schedule" size="sm" className="gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="billing-sync-schedule" className="text-lg font-semibold text-gray-800 dark:text-white/90">Programación automática</h2>
        {schedule && <Badge variant={active ? "success" : "neutral"}>{active ? "Activa" : "Inactiva"}</Badge>}
      </div>
      {loading && <p role="status" className="text-sm text-gray-500 dark:text-gray-400">Cargando la programación…</p>}
      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
      {schedule && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <InfoCard icon={<CalendarIcon className="size-5" />} label="Frecuencia">
            {schedule.frecuencia === "DIARIA" ? "Diaria" : schedule.frecuencia}
          </InfoCard>
          <InfoCard icon={<CalendarIcon className="size-5" />} label="Próxima ejecución">
            {schedule.proxima_ejecucion ? formatTimestamp(schedule.proxima_ejecucion) : "No programada"}
          </InfoCard>
          <InfoCard icon={<CalendarIcon className="size-5" />} label="Hora programada">
            {formatScheduledTime(schedule.hora_programada)}
          </InfoCard>
          <InfoCard icon={<CalendarIcon className="size-5" />} label="Zona horaria">{schedule.zona_horaria}</InfoCard>
          <InfoCard icon={<CheckIcon className="size-5" />} label="Tipo de sincronización">
            {modeLabels[schedule.tipo_sincronizacion]}
          </InfoCard>
          <InfoCard icon={<CheckIcon className="size-5" />} label="Estrategia de detección">
            {strategyLabels[schedule.estrategia_deteccion]}
          </InfoCard>
          <InfoCard icon={<CheckIcon className="size-5" />} label="Última ejecución exitosa">
            {schedule.ultima_ejecucion_exitosa ? formatTimestamp(schedule.ultima_ejecucion_exitosa) : "Sin ejecuciones exitosas"}
          </InfoCard>
        </div>
      )}
    </Card>
  );
}
