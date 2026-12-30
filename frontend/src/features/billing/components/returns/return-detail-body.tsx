import { useCanSeeCreator } from "../../use-can-see-creator";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Eye } from "lucide-react";
import { ActionIconButton } from "@/components/shared/action-icon-button";
import { Table, TableBody, TableCell, TableContainer, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime } from "../../format-datetime";
import { DOCUMENT_STATUS_LABELS, type ReturnDetail, type ReturnDocument } from "../../return-types";
import { SUPPORT_TYPES, formatSize } from "../../support-types";
import { ReturnStatusBadge } from "./return-status-badge";

export const supportLabel = (code: string) => SUPPORT_TYPES.find((type) => type.code === code)?.label ?? code;


export { EventTimeline } from "./return-timeline";

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return <Card size="sm" className="min-w-0 gap-1"><dt className="text-xs text-gray-500 dark:text-gray-400">{label}</dt><dd className="break-words text-sm font-medium text-gray-800 dark:text-white/90">{value || "Sin información"}</dd></Card>;
}

export function ReturnSummary({ detail }: { detail: ReturnDetail }) {
  const kind = detail.tipo_registro === "ADMISION" ? "Admisión" : "Transacción";
  return <div className="flex flex-wrap items-center gap-3 rounded-lg bg-gray-50 p-4 dark:bg-white/5" aria-label="Resumen de la devolución">
    <strong className="break-all">{kind} {detail.numero || "Sin información"}</strong>
    <span>Fecha de devolución: {detail.fecha_creacion ? formatDateTime(detail.fecha_creacion) : "Sin información"}</span>
    <Badge variant="info">Ciclo {detail.ciclo}</Badge><ReturnStatusBadge status={detail.estado} />
  </div>;
}

export function RecordInformation({ detail }: { detail: ReturnDetail }) {
  const canSeeCreator = useCanSeeCreator();
  const fields: [string, React.ReactNode][] = [
    ["Tipo de registro", detail.tipo_registro === "ADMISION" ? "Admisión" : "Transacción"],
    ["Número", detail.numero], ["Ciclo", detail.ciclo], ["Paciente", detail.paciente],
    ["Documento de identificación", detail.numero_documento], ["Empresa / EPS", detail.empresa],
    ["Número de factura", detail.numero_factura || "Sin factura"],
    ...(canSeeCreator ? [["Usuario que realizó la devolución", detail.creada_por] as [string, React.ReactNode]] : []), ["Asesor asignado", detail.asignado_a],
    ["Fecha de devolución", detail.fecha_creacion ? formatDateTime(detail.fecha_creacion) : null],
  ];
  return <section className="space-y-3"><h3 className="font-semibold">Información del registro</h3>
    <dl className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">{fields.map(([label, value]) => <Field key={label} label={label} value={value} />)}</dl>
  </section>;
}

/** Reason badges (TailAdmin light-background Warning). Shared by every view that shows a return reason. */
/** Reason names as light-background Warning badges in a wrapping container. */
export function ReasonBadgeList({ names }: { names: string[] }) {
  return <div className="flex min-w-0 flex-wrap gap-2">{names.map(name => <Badge key={name} variant="warning" className="max-w-full whitespace-normal break-words text-center">{name}</Badge>)}</div>;
}

export function ReasonBadges({ detail, className }: { detail: ReturnDetail; className?: string }) {
  return <div aria-label="Motivos de devolución" className={"flex flex-wrap gap-2 " + (className ?? "")}>{detail.motivos?.length ? detail.motivos.map(reason => <Badge key={reason.id} variant="warning" title={reason.descripcion || undefined}>{reason.nombre}</Badge>) : <Badge variant="warning">{detail.motivo || "Sin información"}</Badge>}</div>;
}

/** Observation with theme-aware tokens: muted label, high-contrast content on a soft surface. */
export function ObservationText({ detail, fallback = "Sin información" }: { detail: ReturnDetail; fallback?: string }) {
  return <div className="space-y-1.5 rounded-lg bg-gray-50 p-4 dark:bg-white/5">
    <h4 className="text-sm font-medium text-gray-500 dark:text-gray-400">Observación</h4>
    <p className="whitespace-pre-wrap break-words text-sm text-gray-800 dark:text-white/90">{detail.observacion || detail.motivo_general || detail.motivo || fallback}</p>
  </div>;
}

export function ReturnReasons({ detail }: { detail: ReturnDetail }) {
  return <section className="space-y-3"><h3 className="font-semibold text-gray-800 dark:text-white/90">Motivos y observación</h3>
    <ReasonBadges detail={detail} />
    <ObservationText detail={detail} />
  </section>;
}

export function VersionLinks({ document, onView }: { document: ReturnDocument; onView: (versionId: string) => void }) {
  return (
    <TableContainer>
      <Table className="w-full min-w-[48rem] table-fixed" aria-label={`Versiones de ${document.tipo_soporte}`}>
        <TableHeader><TableRow>
          {["Soporte", "Versión", "Origen", "Archivo", "Tamaño", "Fecha"].map(label => <TableCell isHeader className="whitespace-normal" key={label}>{label}</TableCell>)}
        </TableRow></TableHeader>
        <TableBody>
          {document.versiones.map((version) => (
            <TableRow key={version.id}>
              <TableCell>{document.tipo_soporte}</TableCell>
              <TableCell>v{version.version}</TableCell>
              <TableCell>{version.origen === "ORIGINAL" ? "Original" : "Corrección"}</TableCell>
              <TableCell className="break-all">{version.nombre_archivo} <ActionIconButton label={`Ver ${version.nombre_archivo}`} tooltip="Ver archivo" onClick={() => onView(version.id)}><Eye aria-hidden="true" /></ActionIconButton></TableCell>
              <TableCell>{formatSize(version.tamano_bytes)}</TableCell>
              <TableCell>{formatDateTime(version.fecha)}</TableCell>
            </TableRow>
          ))}
          {document.versiones.length === 0 && <TableRow><TableCell colSpan={6}>Soporte no enviado originalmente.</TableCell></TableRow>}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

export function DocumentHeading({ document }: { document: ReturnDocument }) {
  const original = document.versiones.find((version) => version.origen === "ORIGINAL");
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium text-gray-800 dark:text-white/90">{document.tipo_soporte} · {supportLabel(document.tipo_soporte)}</p>
        <Badge variant={document.estado === "PENDIENTE" ? "warning" : document.estado === "RECHAZADO" ? "error" : "success"}>{DOCUMENT_STATUS_LABELS[document.estado]}</Badge>
      </div>
      <p className="text-xs text-gray-500 dark:text-gray-400">Archivo original: {original?.nombre_archivo ?? "No enviado"}</p>
      {document.motivo && <p className="mt-1 text-sm">Motivo: {document.motivo}</p>}
      {document.observacion && <p className="whitespace-pre-wrap break-words text-sm">Observación: {document.observacion}</p>}
    </div>
  );
}
