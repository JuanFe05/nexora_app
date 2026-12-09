import { Building2, CalendarDays, FileText, Hash, IdCard, Receipt, User } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { formatDateTime } from "../format-datetime";
import type { SupportRecord } from "../support-types";

const managementVariant = { Pendiente: "warning", Entregado: "success", Devuelto: "error", Anulado: "neutral" } as const;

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
export function SupportRecordCard({ record }: { record: SupportRecord }) {
  const admission = record.tipo === "admision";
  const variant = managementVariant[record.estado_gestion as keyof typeof managementVariant] ?? "info";
  return (
    <Card aria-label="Información del registro">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">{admission ? "Admisión" : "Transacción"} {record.numero}</h2>
        <div className="flex flex-wrap gap-2">
          <Badge variant="info">Origen: {record.estado_origen ?? "—"}</Badge>
          <Badge variant={variant}>Gestión: {record.estado_gestion}</Badge>
        </div>
      </div>
      <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Item icon={<Hash />} label={admission ? "Número de admisión" : "Número de transacción"}>{record.numero}</Item>
        <Item icon={<User />} label="Paciente">{record.paciente}</Item>
        <Item icon={<IdCard />} label="Documento">{record.tipo_documento} {record.numero_documento}</Item>
        <Item icon={<Building2 />} label="Empresa / EPS">{record.empresa}</Item>
        <Item icon={<CalendarDays />} label={admission ? "Fecha de admisión" : "Fecha de transacción"}>{formatDateTime(record.fecha)}</Item>
        <Item icon={<FileText />} label="Estado de origen">{record.estado_origen ?? "—"}</Item>
        <Item icon={<FileText />} label="Estado de gestión">{record.estado_gestion}</Item>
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
