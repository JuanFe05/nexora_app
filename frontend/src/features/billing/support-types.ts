export const SUPPORT_TYPES = [
  { code: "LDP", label: "Lista de precios" },
  { code: "CRC", label: "Comprobante de recibido del usuario" },
  { code: "OPF", label: "Orden o prescripción facultativa" },
  { code: "HEV", label: "Resumen de atención u hoja de evolución" },
  { code: "HUA", label: "Hoja de atención de urgencias" },
  { code: "HAM", label: "Hoja de administración de medicamentos" },
  { code: "PDX", label: "Resultado de los procedimientos de apoyo diagnóstico" },
  { code: "TAP", label: "Traslado asistencial de pacientes" },
  { code: "FAT", label: "Factura de venta por el cobro a la aseguradora" },
  { code: "OTROS", label: "Otros documentos" },
] as const;

export type SupportTypeCode = (typeof SUPPORT_TYPES)[number]["code"];
export type RecordKind = "admision" | "transaccion";

/** Maximum files in the multi-file category («OTROS»). */
export const MAX_OTHER_SUPPORTS = 3;

const MANDATORY: Record<RecordKind, readonly SupportTypeCode[]> = { admision: ["LDP", "CRC"], transaccion: ["LDP"] };
const ALLOWED: Record<RecordKind, readonly SupportTypeCode[]> = {
  admision: SUPPORT_TYPES.map((type) => type.code),
  transaccion: ["LDP", "OPF", "HEV", "PDX"],
};

export type SupportTypeConfig = { code: SupportTypeCode; label: string; required: boolean; maxFiles: number };

/** Support categories of a record kind, in display order, with their requirement and file limit. */
export function supportTypesFor(kind: RecordKind): SupportTypeConfig[] {
  return SUPPORT_TYPES.filter((type) => ALLOWED[kind].includes(type.code)).map((type) => ({
    code: type.code, label: type.label, required: MANDATORY[kind].includes(type.code), maxFiles: type.code === "OTROS" ? MAX_OTHER_SUPPORTS : 1,
  }));
}

export const RECORD_KINDS: { value: RecordKind; label: string }[] = [
  { value: "admision", label: "Admisión" },
  { value: "transaccion", label: "Transacción" },
];

export type StoredSupport = {
  id: string;
  tipo_soporte: SupportTypeCode;
  consecutivo: number;
  nombre_archivo: string;
  tamano_bytes: number;
  fecha_envio: string | null;
  usuario_envia: string | null;
};

export type SupportRecord = {
  id: string;
  tipo: RecordKind;
  numero: string;
  fecha: string | null;
  numero_factura: string | null;
  empresa: string;
  tipo_documento: string;
  numero_documento: string;
  paciente: string;
  estado_origen: string | null;
  estado_gestion: string;
  fecha_entrega_soportes: string | null;
  usuario_envia: string | null;
  elegible: boolean;
  motivo_no_elegible: string | null;
  limite_bytes: number;
  soportes: StoredSupport[];
};

/** Uniform per-file limit for supports (5 MiB), shown to the user as 5 MB. */
export const SUPPORT_MAX_BYTES = 5 * 1024 * 1024;

export function formatSize(bytes: number) {
  const mb = bytes >= 1024 * 1024;
  const value = bytes / (mb ? 1024 * 1024 : 1024);
  return `${new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 }).format(value)} ${mb ? "MB" : "KB"}`;
}

/** Real PDF check: declared MIME, non-empty, size limit and the `%PDF-` signature plus `%%EOF` tail. */
export async function validatePdf(file: File, maxBytes: number): Promise<string | null> {
  if (file.size === 0) return "El archivo está vacío y no puede procesarse.";
  if (file.size > maxBytes) return `El archivo supera el tamaño máximo permitido de ${formatSize(maxBytes)}.`;
  if (file.type && file.type !== "application/pdf") return "Solo se permiten archivos PDF.";
  const head = new TextDecoder().decode(await file.slice(0, 5).arrayBuffer());
  if (head !== "%PDF-") return "Solo se permiten archivos PDF.";
  const tail = new TextDecoder().decode(await file.slice(Math.max(0, file.size - 1024)).arrayBuffer());
  if (!tail.includes("%%EOF")) return "Solo se permiten archivos PDF.";
  return null;
}

