import { formatDateTime } from "../../format-datetime";
import type { ReturnDetail, ReturnStatus } from "../../return-types";
import { ReturnStatusBadge } from "./return-status-badge";

const labels: Record<string, string> = {
  CREADA: "Devolución creada", EN_GESTION: "Devolución en gestión",
  CORRECCION_CARGADA: "Corrección cargada", REENVIADA: "Soportes reenviados",
  ACEPTADA: "Corrección aceptada", NUEVA_DEVOLUCION: "Nueva devolución registrada", CERRADA: "Devolución cerrada",
};
const statuses: Record<string, ReturnStatus | undefined> = {
  CREADA: "PENDIENTE", EN_GESTION: "EN_GESTION", REENVIADA: "REENVIADA", ACEPTADA: "ACEPTADA", CERRADA: "CERRADA",
};

/** Displays only recorded events, without synthesizing workflow steps. */
export function EventTimeline({ events }: { events: ReturnDetail["eventos"] }) {
  if (!events.length) return <p>No hay eventos registrados para esta devolución.</p>;
  return <ol aria-label="Trazabilidad del proceso" className="ml-2 border-l border-gray-200 dark:border-gray-800">
    {[...events].sort((a,b) => Date.parse(a.fecha) - Date.parse(b.fecha)).map(event => {
      const status = statuses[event.accion];
      return <li key={event.id} className="relative min-w-0 space-y-2 pb-6 pl-6 break-words">
        <span aria-hidden="true" className="absolute -left-1.5 top-1 h-3 w-3 rounded-full bg-brand-500" />
        <div className="flex flex-wrap items-center gap-2"><h4 className="font-medium">{labels[event.accion] ?? event.accion}</h4>{status && <ReturnStatusBadge status={status} />}</div>
        <p className="text-xs text-gray-500 dark:text-gray-400">{event.usuario || "Sin información"} · {formatDateTime(event.fecha)}</p>
        {event.detalle && <p className="whitespace-pre-wrap break-words">{event.detalle}</p>}
      </li>;
    })}
  </ol>;
}
