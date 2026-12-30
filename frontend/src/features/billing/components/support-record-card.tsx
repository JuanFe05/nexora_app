import { Building2, CalendarDays, FileText, Hash, IdCard, Receipt, User } from "lucide-react";
import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { formatDateTime } from "../format-datetime";
import { ManagementStatusBadge, SourceStatusBadge, managementVariant, sourceVariant } from "../status-badges";
import type { ReturnDetail } from "../return-types";
import { ReturnStatusBadge } from "./returns/return-status-badge";
import type { SupportRecord } from "../support-types";

/** Color of the status dot; mirrors the Badge variants so the indicator and the badge always agree. */
const dotTone = {
  success: "bg-green-500",
  warning: "bg-amber-500",
  error: "bg-red-500",
  info: "bg-blue-500",
  neutral: "bg-gray-400",
} as const;

type Tone = keyof typeof dotTone;

/** One independent card per datum: own background, border, light-blue icon box, label on top, value below. */
function Item({ icon, label, tone, children }: { icon: ReactNode; label: string; tone?: Tone; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-start gap-3 rounded-xl border border-gray-200 bg-gray-50 p-4 dark:border-gray-800 dark:bg-white/2">
      <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-500 dark:bg-brand-500/15 dark:text-brand-400 [&_svg]:size-5">{icon}</span>
      <div className="min-w-0 flex-1">
        <dt className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
          {tone && <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${dotTone[tone]}`} />}
          {label}
        </dt>
        <dd className="mt-1 break-words text-sm font-semibold text-gray-800 dark:text-white/90">{children}</dd>
      </div>
    </div>
  );
}

const sourceTone = (value: string): Tone => sourceVariant[value.trim().toUpperCase() as keyof typeof sourceVariant] ?? "info";
const managementTone = (value: string): Tone => managementVariant[value as keyof typeof managementVariant] ?? "info";

/** Section 2: main data of the selected admission or transaction, with status badges and eligibility. */
export function SupportRecordCard({ record, returnContext }: { record?: SupportRecord; returnContext?: ReturnDetail }) {
  if (returnContext) {
    const detail = returnContext;
    const fields: [string, ReactNode][] = [
      ["Tipo de registro", detail.tipo_registro === "ADMISION" ? "Admisión" : "Transacción"],
      ["Número", detail.numero], ["Paciente", detail.paciente],
      ["Documento de identificación", detail.numero_documento], ["Empresa / EPS", detail.empresa],
      ["Número de factura", detail.numero_factura],
      ["Estado de origen", detail.estado_origen ? <SourceStatusBadge value={detail.estado_origen} /> : "—"],
      ["Estado de devolución", <ReturnStatusBadge key="status" status={detail.estado} />],
      ["Número de ciclo", detail.ciclo],
      ...(detail.creada_por ? [["Usuario que realizó la devolución", detail.creada_por] as [string, ReactNode]] : []),
      ["Asesor asignado", detail.asignado_a], ["Fecha de devolución", formatDateTime(detail.fecha_creacion)],
    ];
    return <Card aria-label="Información del registro">
      <h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">{detail.tipo_registro === "ADMISION" ? "Información de la admisión" : "Información de la transacción"}</h2>
      <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{fields.map(([label, value]) => <Item key={label} icon={<FileText />} label={label}>{value ?? "—"}</Item>)}</dl>
    </Card>;
  }
  if (!record) return null;
  const admission = record.tipo === "admision";
  return (
    <Card aria-label="Información del registro">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">{admission ? "Información de la admisión" : "Información de la transacción"}</h2>
      </div>
      <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Item icon={<Hash />} label={admission ? "Número de admisión" : "Número de transacción"}>{record.numero}</Item>
        <Item icon={<User />} label="Paciente">{record.paciente}</Item>
        <Item icon={<IdCard />} label="Documento">{record.tipo_documento} {record.numero_documento}</Item>
        <Item icon={<Building2 />} label="Empresa / EPS">{record.empresa}</Item>
        <Item icon={<CalendarDays />} label={admission ? "Fecha de admisión" : "Fecha de transacción"}>{formatDateTime(record.fecha)}</Item>
        <Item icon={<FileText />} label="Estado de origen" tone={record.estado_origen ? sourceTone(record.estado_origen) : undefined}>{record.estado_origen ? <SourceStatusBadge value={record.estado_origen} /> : "—"}</Item>
        <Item icon={<FileText />} label="Estado de gestión" tone={managementTone(record.estado_gestion)}><ManagementStatusBadge value={record.estado_gestion} /></Item>
        <Item icon={<Receipt />} label="Número de factura">{record.numero_factura || "Sin factura"}</Item>
      </dl>
      {!record.elegible && (
        <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
          No se pueden cargar ni enviar soportes: {record.motivo_no_elegible}
        </p>
      )}
    </Card>
  );
}
