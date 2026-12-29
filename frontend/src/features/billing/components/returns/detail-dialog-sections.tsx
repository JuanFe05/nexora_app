import { useCanSeeCreator } from "../../use-can-see-creator";
import { CalendarDays, UserRound } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { ReturnDetail } from "../../return-types";
import { formatDateTime } from "../../format-datetime";
import { ReasonBadges } from "./return-detail-body";
import { ReturnStatusBadge } from "./return-status-badge";
import { RecordCardGrid } from "./record-card-grid";
import { ReturnDialogSection as Section, type InfoItem } from "./return-dialog-presentation";

/** Shared read-only record, creator, reasons and observation cards for detail and history. */
export function DetailDialogSections({ detail }: { detail: ReturnDetail }) {
  const canSeeCreator = useCanSeeCreator();
  const date = detail.fecha_creacion ? formatDateTime(detail.fecha_creacion) : "Sin información";
  const items: InfoItem[] = [
    ["Tipo de registro", detail.tipo_registro === "ADMISION" ? "Admisión" : "Transacción"],
    ["Número", detail.numero], ["Ciclo", <Badge variant="info">Ciclo {detail.ciclo}</Badge>],
    ["Paciente", detail.paciente], ["Documento de identificación", detail.numero_documento],
    ["Empresa / EPS", detail.empresa], ["Número de factura", detail.numero_factura || "Sin factura"],
    ...(canSeeCreator ? [["Usuario que realizó la devolución", detail.creada_por] as InfoItem] : []), ["Asesor asignado", detail.asignado_a],
    ["Fecha de devolución", date], ["Estado de devolución", <ReturnStatusBadge status={detail.estado} />],
  ];
  return <>
    <RecordCardGrid title="Información del registro" items={items.map(([label, value]) => [label, value || "Sin información"])} />
    <div className={`grid min-w-0 grid-cols-1 gap-4${canSeeCreator ? " md:grid-cols-2" : ""}`}>
      {canSeeCreator && <Section title="Información del creador">
        <div className="flex items-start gap-2"><UserRound aria-hidden="true" className="size-4 text-gray-400" /><div><p className="text-xs text-gray-500">Usuario que realizó la devolución</p><p className="font-medium">{detail.creada_por || "Sin información"}</p></div></div>
        <div className="flex items-start gap-2"><CalendarDays aria-hidden="true" className="size-4 text-gray-400" /><div><p className="text-xs text-gray-500">Fecha de creación</p><p className="font-medium">{date}</p></div></div>
      </Section>}
      <Section title="Motivos de devolución"><ReasonBadges detail={detail} /></Section>
    </div>
    <Section title="Observaciones del registro"><p className="rounded-lg bg-gray-50 p-4 text-sm leading-relaxed whitespace-pre-wrap break-words dark:bg-white/5">{detail.observacion || detail.motivo_general || detail.motivo || "Sin información"}</p></Section>
  </>;
}
