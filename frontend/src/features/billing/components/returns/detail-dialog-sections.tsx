import { useId, type ReactNode } from "react";
import { CalendarDays, History, MessageSquareText, Route, Tags, UserRound } from "lucide-react";
import { ExpandableText } from "@/components/shared/expandable-text";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "../../format-datetime";
import type { ReturnDetail } from "../../return-types";
import { useCanSeeCreator } from "../../use-can-see-creator";
import { Panel, RecordInformationCard, type InfoItem } from "../record-information";
import { EventTimeline, ReasonBadges } from "./return-detail-body";
import { ReturnStatusBadge } from "./return-status-badge";

/** Record data of one return cycle, shared by the detail and history dialogs. */
export function ReturnRecordInformation({ detail, advisorField }: { detail: ReturnDetail; advisorField?: ReactNode }) {
  const canSeeCreator = useCanSeeCreator();
  const recordTitle = useId();
  const items: InfoItem[] = [
    ["Tipo de registro", detail.tipo_registro === "ADMISION" ? "Admisión" : "Transacción"],
    ["Número de admisión o transacción", detail.numero], ["Ciclo", <Badge variant="info">Ciclo {detail.ciclo}</Badge>],
    ["Paciente", detail.paciente], ["Documento de identificación", detail.numero_documento],
    ["Empresa / EPS", detail.empresa], ["Número de factura", detail.numero_factura || "Sin factura"],
    ...(canSeeCreator ? [["Usuario que realizó la devolución", detail.creada_por] as InfoItem] : []), ["Asesor asignado", advisorField ?? detail.asignado_a],
    ["Fecha de devolución", detail.fecha_creacion ? formatDateTime(detail.fecha_creacion) : null], ["Estado de devolución", <ReturnStatusBadge status={detail.estado} />],
  ];
  return <RecordInformationCard id={recordTitle} items={items.map(([label, value]) => [label, value || "Sin información"])} />;
}

/*
 * Section pattern of the return dialogs, taken from «Historial completo»: every block is a Panel.
 * Detail, review and history compose these instead of styling their own sections.
 */

function CreatorRow({ icon, label, value }: { icon: ReactNode; label: string; value?: string | null }) {
  return <div className="flex min-w-0 items-start justify-between gap-4 py-2.5">
    <dt className="flex items-start gap-2 text-gray-500 dark:text-gray-400"><span aria-hidden="true" className="mt-0.5 shrink-0 text-gray-400">{icon}</span>{label}:</dt>
    <dd className="min-w-0 break-words text-end font-medium text-gray-800 dark:text-white/90">{value || "Sin información"}</dd>
  </div>;
}

/** «Información del creador» (when the user may see it) beside «Motivos de devolución». */
export function CreatorAndReasons({ detail, children }: { detail: ReturnDetail; children: ReactNode }) {
  const canSeeCreator = useCanSeeCreator();
  const id = useId();
  return <div className={`grid min-w-0 grid-cols-1 gap-6${canSeeCreator ? " md:grid-cols-2" : ""}`}>
    {canSeeCreator && <Panel id={`${id}-creator`} title="Información del creador" icon={<UserRound className="size-4" />}>
      <dl className="divide-y divide-gray-100 px-6 py-2 text-sm dark:divide-gray-800">
        <CreatorRow icon={<UserRound className="size-4" />} label="Usuario que realizó la devolución" value={detail.creada_por} />
        <CreatorRow icon={<CalendarDays className="size-4" />} label="Fecha de creación" value={detail.fecha_creacion ? formatDateTime(detail.fecha_creacion) : null} />
      </dl>
    </Panel>}
    <Panel id={`${id}-reasons`} title="Motivos de devolución" icon={<Tags className="size-4" />}>
      <div className="px-6 py-4">{children}</div>
    </Panel>
  </div>;
}

export function ObservationPanel({ children }: { children: ReactNode }) {
  const id = useId();
  return <Panel id={id} title="Observaciones del registro" icon={<MessageSquareText className="size-4" />}>
    <div className="p-4">{children}</div>
  </Panel>;
}

/** Read-only long text on a soft surface; long content starts collapsed. */
export function ReadingText({ text }: { text: string }) {
  return <div className="rounded-lg bg-gray-50 p-4 dark:bg-white/5"><ExpandableText text={text} /></div>;
}

export function TraceabilityPanel({ events, onHistory }: { events: ReturnDetail["eventos"]; onHistory: () => void }) {
  const id = useId();
  return <Panel id={id} title="Trazabilidad del proceso" icon={<Route className="size-4" />}>
    <div className="space-y-3 p-4">
      <EventTimeline events={events} />
      <Button type="button" variant="outline" size="sm" onClick={onHistory}><History aria-hidden="true" />Historial completo</Button>
    </div>
  </Panel>;
}

/** Read-only record, creator, reasons and observation of a return cycle. */
export function DetailDialogSections({ detail, advisorField }: { detail: ReturnDetail; advisorField?: ReactNode }) {
  return <>
    <ReturnRecordInformation detail={detail} advisorField={advisorField} />
    <CreatorAndReasons detail={detail}><ReasonBadges detail={detail} /></CreatorAndReasons>
    <ObservationPanel><ReadingText text={detail.observacion || detail.motivo_general || detail.motivo || "Sin información"} /></ObservationPanel>
  </>;
}
