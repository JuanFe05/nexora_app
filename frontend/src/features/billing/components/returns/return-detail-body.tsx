import { Button } from "@/components/ui/button";
import { formatDateTime } from "../../format-datetime";
import { DOCUMENT_STATUS_LABELS, type ReturnDetail, type ReturnDocument } from "../../return-types";
import { SUPPORT_TYPES, formatSize } from "../../support-types";
import { ReturnStatusBadge } from "./return-status-badge";

export const supportLabel = (code: string) => SUPPORT_TYPES.find((type) => type.code === code)?.label ?? code;

const EVENT_LABELS: Record<string, string> = {
  CREADA: "Devolución creada",
  EN_GESTION: "En gestión",
  CORRECCION_CARGADA: "Corrección cargada",
  REENVIADA: "Documentos reenviados",
  ACEPTADA: "Corrección aceptada",
  NUEVA_DEVOLUCION: "Nueva devolución registrada",
  CERRADA: "Devolución cerrada",
};

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-gray-500 dark:text-gray-400">{label}</dt>
      <dd className="text-sm text-gray-800 dark:text-white/90">{children}</dd>
    </div>
  );
}

export function ReturnSummary({ detail }: { detail: ReturnDetail }) {
  return (
    <dl className="grid gap-3 sm:grid-cols-2">
      <Field label="Registro">{detail.tipo_registro === "ADMISION" ? "Admisión" : "Transacción"} {detail.numero}</Field>
      <Field label="Estado"><ReturnStatusBadge status={detail.estado} /></Field>
      <Field label="Paciente">{detail.paciente}</Field>
      <Field label="Documento">{detail.numero_documento}</Field>
      <Field label="Empresa / EPS">{detail.empresa}</Field>
      <Field label="Número de factura">{detail.numero_factura ?? "—"}</Field>
      <Field label="Fecha de devolución">{formatDateTime(detail.fecha_creacion)}</Field>
      <Field label="Ciclo">{detail.ciclo}</Field>
      <Field label="Devuelta por">{detail.creada_por ?? "—"}</Field>
      <Field label="Asignada a">{detail.asignado_a ?? "—"}</Field>
      <div className="sm:col-span-2"><Field label="Motivo general">{detail.motivo ? `${detail.motivo} — ` : ""}{detail.motivo_general}</Field></div>
    </dl>
  );
}

export function VersionLinks({ document, onView }: { document: ReturnDocument; onView: (versionId: string) => void }) {
  return (
    <ul className="mt-2 space-y-1 text-xs text-gray-600 dark:text-gray-400" aria-label={`Versiones de ${document.tipo_soporte}`}>
      {document.versiones.map((version) => (
        <li key={version.id} className="flex flex-wrap items-center gap-2">
          <span>v{version.version} · {version.origen === "ORIGINAL" ? "Original" : "Corrección"} · {version.nombre_archivo} · {formatSize(version.tamano_bytes)} · {formatDateTime(version.fecha)}</span>
          <Button type="button" variant="link" size="xs" onClick={() => onView(version.id)} aria-label={`Ver ${version.nombre_archivo}`}>Ver</Button>
        </li>
      ))}
      {document.versiones.length === 0 && <li>Soporte no enviado originalmente.</li>}
    </ul>
  );
}

export function DocumentHeading({ document }: { document: ReturnDocument }) {
  const original = document.versiones.find((version) => version.origen === "ORIGINAL");
  return (
    <div>
      <p className="font-medium text-gray-800 dark:text-white/90">{document.tipo_soporte} · {supportLabel(document.tipo_soporte)}</p>
      <p className="text-xs text-gray-500 dark:text-gray-400">Archivo original: {original?.nombre_archivo ?? "No enviado"}</p>
      <p className="mt-1 text-sm text-gray-700 dark:text-gray-300">Motivo: {document.motivo ?? "—"}</p>
      <p className="text-sm text-gray-700 dark:text-gray-300">Observación: {document.observacion}</p>
      <p className="text-xs text-gray-500 dark:text-gray-400">Estado de la corrección: {DOCUMENT_STATUS_LABELS[document.estado]}</p>
    </div>
  );
}

export function EventTimeline({ events }: { events: ReturnDetail["eventos"] }) {
  return (
    <ol className="space-y-2 border-s border-gray-200 ps-4 text-sm dark:border-gray-800" aria-label="Historial de la devolución">
      {events.map((event) => (
        <li key={event.id}>
          <p className="text-gray-800 dark:text-white/90">{EVENT_LABELS[event.accion] ?? event.accion}</p>
          <p className="text-xs text-gray-500 dark:text-gray-400">{formatDateTime(event.fecha)} · {event.usuario ?? "—"}{event.detalle ? ` · ${event.detalle}` : ""}</p>
        </li>
      ))}
    </ol>
  );
}
