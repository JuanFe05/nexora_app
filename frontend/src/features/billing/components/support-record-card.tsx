import { Building2, CalendarDays, FileText, Hash, IdCard, Receipt, User } from "lucide-react";
import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { formatDateTime } from "../format-datetime";
import { ManagementStatusBadge, SourceStatusBadge } from "../status-badges";
import type { ReturnDetail } from "../return-types";
import { ReturnStatusBadge } from "./returns/return-status-badge";
import type { SupportRecord } from "../support-types";


function Item({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-start gap-3">
      <span aria-hidden="true" className="mt-0.5 text-gray-400 dark:text-gray-500 [&_svg]:size-4">{icon}</span>
      <div className="min-w-0">
        <dt className="text-xs text-gray-500 dark:text-gray-400">{label}</dt>
        <dd className="break-words text-sm font-medium text-gray-800 dark:text-white/90">{children}</dd>
      </div>
    </div>
  );
}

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
      ["Número de ciclo", detail.ciclo], ["Usuario que realizó la devolución", detail.creada_por],
      ["Asesor asignado", detail.asignado_a], ["Fecha de devolución", formatDateTime(detail.fecha_creacion)],
    ];
    return <Card aria-label="Información del registro">
      <h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">{detail.tipo_registro === "ADMISION" ? "Admisión" : "Transacción"} {detail.numero}</h2>
      <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{fields.map(([label, value]) => <Item key={label} icon={<FileText />} label={label}>{value ?? "—"}</Item>)}</dl>
    </Card>;
  }
  if (!record) return null;
  const admission = record.tipo === "admision";
  return (
    <Card aria-label="Información del registro">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">{admission ? "Admisión" : "Transacción"} {record.numero}</h2>
      </div>
      <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Item icon={<Hash />} label={admission ? "Número de admisión" : "Número de transacción"}>{record.numero}</Item>
        <Item icon={<User />} label="Paciente">{record.paciente}</Item>
        <Item icon={<IdCard />} label="Documento">{record.tipo_documento} {record.numero_documento}</Item>
        <Item icon={<Building2 />} label="Empresa / EPS">{record.empresa}</Item>
        <Item icon={<CalendarDays />} label={admission ? "Fecha de admisión" : "Fecha de transacción"}>{formatDateTime(record.fecha)}</Item>
        <Item icon={<FileText />} label="Estado de origen">{record.estado_origen ? <SourceStatusBadge value={record.estado_origen} /> : "—"}</Item>
        <Item icon={<FileText />} label="Estado de gestión"><ManagementStatusBadge value={record.estado_gestion} /></Item>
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
