import { FileText } from "lucide-react";
import { formatDateTime } from "../format-datetime";
import { ManagementStatusBadge, SourceStatusBadge } from "../status-badges";
import type { ReturnDetail } from "../return-types";
import { ReturnStatusBadge } from "./returns/return-status-badge";
import type { SupportRecord } from "../support-types";
import { Panel, RecordRows, type InfoItem } from "./record-information";

/** Rows for the selected admission or transaction, from the record lookup or from a return's detail. */
function recordItems(record: SupportRecord): InfoItem[] {
  const admission = record.tipo === "admision";
  return [
    [admission ? "Número de admisión" : "Número de transacción", record.numero],
    ["Paciente", record.paciente],
    ["Documento", `${record.tipo_documento} ${record.numero_documento}`],
    ["Empresa / EPS", record.empresa],
    [admission ? "Fecha de admisión" : "Fecha de transacción", formatDateTime(record.fecha)],
    ["Estado de origen", record.estado_origen ? <SourceStatusBadge value={record.estado_origen} /> : "—"],
    ["Estado de gestión", <ManagementStatusBadge key="management" value={record.estado_gestion} />],
    ["Número de factura", record.numero_factura || "Sin factura"],
  ];
}

function returnItems(detail: ReturnDetail): InfoItem[] {
  return [
    ["Tipo de registro", detail.tipo_registro === "ADMISION" ? "Admisión" : "Transacción"],
    ["Número", detail.numero], ["Paciente", detail.paciente],
    ["Documento de identificación", detail.numero_documento], ["Empresa / EPS", detail.empresa],
    ["Número de factura", detail.numero_factura],
    ["Estado de origen", detail.estado_origen ? <SourceStatusBadge value={detail.estado_origen} /> : "—"],
    ["Estado de devolución", <ReturnStatusBadge key="status" status={detail.estado} />],
    ["Número de ciclo", detail.ciclo],
    ...(detail.creada_por ? [["Usuario que realizó la devolución", detail.creada_por] as InfoItem] : []),
    ["Asesor asignado", detail.asignado_a], ["Fecha de devolución", formatDateTime(detail.fecha_creacion)],
  ];
}

/** Section 2: main data of the selected admission or transaction, with status badges and eligibility. */
export function SupportRecordCard({ record, returnContext }: { record?: SupportRecord; returnContext?: ReturnDetail }) {
  if (!returnContext && !record) return null;
  const title = returnContext
    ? (returnContext.tipo_registro === "ADMISION" ? "Información de la admisión" : "Información de la transacción")
    : (record!.tipo === "admision" ? "Información de la admisión" : "Información de la transacción");
  const items = returnContext ? returnItems(returnContext) : recordItems(record!);
  return (
    <Panel id="support-record-title" aria-label="Información del registro" title={title}
      icon={<FileText className="size-4" />} className="shrink-0">
      <div className="px-6 py-2"><RecordRows items={items} /></div>
      {record && !record.elegible && (
        <p role="alert" className="mx-6 mb-5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
          No se pueden cargar ni enviar soportes: {record.motivo_no_elegible}
        </p>
      )}
    </Panel>
  );
}
