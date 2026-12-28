import type { FileImportItem, FileImportSlot } from "./types";

export function formatFileSize(bytes: number) {
  const megabytes = bytes >= 1024 * 1024;
  const value = bytes / (megabytes ? 1024 * 1024 : 1024);
  return `${new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 }).format(value)} ${megabytes ? "MB" : "KB"}`;
}

export const fileExtension = (name: string) => (name.includes(".") ? (name.split(".").pop() ?? "").toLowerCase() : "");
export const fileKey = (file: File) => `${file.name}|${file.size}|${file.lastModified}`;

const formats: Record<string, string> = {
  csv: "Valores separados por comas",
  pdf: "Documento PDF",
  xls: "Excel 97-2003",
  xlsx: "Hoja de cálculo Excel",
  xlsm: "Hoja de cálculo Excel",
  txt: "Texto plano",
  png: "Imagen PNG",
  jpg: "Imagen JPEG",
  jpeg: "Imagen JPEG",
  json: "Documento JSON",
  doc: "Documento Word",
  docx: "Documento Word",
};
export const fileFormat = (name: string) => formats[fileExtension(name)] ?? "Archivo";

export function acceptedFormatsLabel(slot: FileImportSlot) {
  return slot.accept.map((extension) => extension.replace(".", "").toUpperCase()).join(", ");
}

export function slotHint(slot: FileImportSlot) {
  if (slot.hint) return slot.hint;
  const formats = `Formato${slot.accept.length > 1 ? "s" : ""} aceptado${slot.accept.length > 1 ? "s" : ""}: ${acceptedFormatsLabel(slot)}`;
  return slot.maxBytes ? `${formats} · Máximo ${formatFileSize(slot.maxBytes)}` : formats;
}

/** Synchronous checks shared by drop and native selection: empty, extension and size. */
export function validateFileBasics(file: File, slot: FileImportSlot): string | null {
  if (!slot.accept.includes(`.${fileExtension(file.name)}`)) {
    return `El archivo «${file.name}» no es compatible. Selecciona un archivo ${slot.accept.map((extension) => extension.replace(".", "").toUpperCase()).join(" o ")}.`;
  }
  if (file.size === 0) return "El archivo está vacío.";
  if (slot.maxBytes && file.size > slot.maxBytes) return `El archivo supera el límite de ${formatFileSize(slot.maxBytes)}.`;
  return null;
}

/** Items that still have to be processed: successful ones are never sent again. */
export const isPending = (item: FileImportItem) => !item.validating && (item.status === "selected" || item.status === "failed");
