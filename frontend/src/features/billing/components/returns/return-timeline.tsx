import { History } from "lucide-react";
import { formatDateTime } from "../../format-datetime";
import type { ReturnDetail, ReturnStatus } from "../../return-types";
import { ReturnStatusBadge } from "./return-status-badge";

const labels: Record<string, string> = {
  CREADA: "Devolución creada", APROBADA: "Devolución aprobada", CANCELADA: "Devolución cancelada",
  EDITADA: "Devolución editada", REVISION_EDITADA: "Revisión editada", EN_GESTION: "Devolución en gestión",
  CORRECCION_CARGADA: "Corrección cargada", REENVIADA: "Soportes reenviados",
  ACEPTADA: "Corrección aceptada", NUEVA_DEVOLUCION: "Nueva devolución registrada",
  CERRADA: "Devolución cerrada (histórico)"
};
const statuses: Record<string, ReturnStatus | undefined> = {
  CREADA: "PENDIENTE", EN_GESTION: "EN_GESTION", REENVIADA: "REENVIADA", ACEPTADA: "ACEPTADA"
};

/** Displays only recorded events, without synthesizing workflow steps. */
export function EventTimeline({ events }: { events: ReturnDetail["eventos"] }) {
  if (!events.length) return <p>No hay eventos registrados para esta devolución.</p>;
  return <ol aria-label="Trazabilidad del proceso" className="ml-3 space-y-4 border-l border-gray-200 dark:border-gray-800">
    {[...events].sort((a,b) => Date.parse(a.fecha) - Date.parse(b.fecha)).map(event => {
      const status = statuses[event.accion];
      return <li key={event.id} className="relative ml-6 min-w-0 space-y-3 rounded-lg bg-gray-50 p-4 text-sm break-words dark:bg-white/5">
        <span aria-hidden="true" className="absolute -left-9 top-4 flex size-6 items-center justify-center rounded-full bg-brand-50 text-brand-500 dark:bg-brand-500/15"><History className="size-3" /></span>
        <div className="flex flex-wrap items-center gap-2"><h4 className="font-medium">{labels[event.accion] ?? event.accion}</h4>{status && <ReturnStatusBadge status={status} />}</div>
        <p className="text-xs text-gray-500 dark:text-gray-400">{event.usuario || "Sin información"} · {formatDateTime(event.fecha)}</p>
        {event.detalle && <p className="whitespace-pre-wrap break-words">{event.detalle}</p>}
      </li>;
    })}
  </ol>;
}
