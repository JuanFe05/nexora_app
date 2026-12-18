import { ApiError } from "@/lib/http/api-error";
import type { SyncEntity, SyncScope, SyncStatus } from "./sync-types";

export const scopeLabels: Record<SyncScope, string> = {
  COMPLETA: "Completa",
  ADMISIONES: "Admisiones",
  TRANSACCIONES: "Transacciones",
};

export const entityLabels: Record<SyncEntity, string> = {
  tipos_empresas: "Tipos de empresas",
  tipos_documentos: "Tipos de documentos",
  sexos: "Sexos",
  estados_origen: "Estados de origen",
  empresas: "Empresas",
  pacientes: "Pacientes",
  admisiones: "Admisiones",
  transacciones: "Transacciones",
};
export const executionLabels = { MANUAL: "Manual", AUTOMATICA: "Automática" };

export const isActiveRun = (status?: SyncStatus) => status === "PENDING" || status === "RUNNING";

const clock = new Intl.DateTimeFormat("es-CO", { hour: "2-digit", minute: "2-digit", hour12: true, timeZone: "America/Bogota" });

export { formatDate as formatWindowDate, formatDateTime as formatTimestamp } from "./format-datetime";

export function formatScheduledTime(value: string) {
  return clock.format(new Date(`2000-01-01T${value}:00-05:00`));
}

export function errorMessage(error: unknown, fallback: string) {
  if (error instanceof ApiError && error.status === 413) return "El archivo supera el tamaño máximo permitido de 5 MB.";
  return error instanceof Error ? error.message : fallback;
}

export const counterColumns = [
  ["leidos", "Leídos"], ["insertados", "Insertados"], ["actualizados", "Actualizados"],
  ["sin_cambios", "Sin cambios"], ["con_error", "Con error"], ["eliminados", "Eliminados"],
] as const;
