export const SUPPORT_TYPES = [
  { code: "HEV", label: "Historia de evolución", multiple: false },
  { code: "PDX", label: "Diagnóstico principal", multiple: false },
  { code: "CRC", label: "Carta de conciliación", multiple: false },
  { code: "TAP", label: "Tratamiento y procedimientos", multiple: false },
  { code: "OPF", label: "Orden de procedimientos", multiple: false },
  { code: "LDP", label: "Listado de procedimientos", multiple: false },
  { code: "HAM", label: "Hoja de administración de medicamentos", multiple: false },
  { code: "OTROS", label: "Documentos adicionales", multiple: true },
] as const;

export type SupportTypeCode = (typeof SUPPORT_TYPES)[number]["code"];
export type RecordKind = "admision" | "transaccion";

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

export type SelectedFile = {
  id: string;
  type: SupportTypeCode;
  file: File;
  /** `error` = local validation (blocks sending); `failed` = rejected on send (retryable). */
  status: "selected" | "uploading" | "sent" | "error" | "failed";
  error?: string;
};

export function formatSize(bytes: number) {
  const mb = bytes >= 1024 * 1024;
  const value = bytes / (mb ? 1024 * 1024 : 1024);
  return `${new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 }).format(value)} ${mb ? "MB" : "KB"}`;
}

/** Real PDF check: declared MIME, non-empty, size limit and the `%PDF-` signature plus `%%EOF` tail. */
export async function validatePdf(file: File, maxBytes: number): Promise<string | null> {
  if (file.size === 0) return "El archivo está vacío.";
  if (file.size > maxBytes) return `El archivo supera el límite de ${formatSize(maxBytes)}.`;
  if (file.type && file.type !== "application/pdf") return "Solo se aceptan archivos PDF.";
  const head = new TextDecoder().decode(await file.slice(0, 5).arrayBuffer());
  if (head !== "%PDF-") return "El contenido no corresponde a un PDF válido.";
  const tail = new TextDecoder().decode(await file.slice(Math.max(0, file.size - 1024)).arrayBuffer());
  if (!tail.includes("%%EOF")) return "El PDF está incompleto o dañado.";
  return null;
}

export const fileKey = (file: File) => `${file.name}|${file.size}|${file.lastModified}`;
