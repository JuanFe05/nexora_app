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

const zone = "America/Bogota";
const dateTime = new Intl.DateTimeFormat("es-CO", { dateStyle: "short", timeStyle: "short", timeZone: zone });
const clock = new Intl.DateTimeFormat("es-CO", { hour: "2-digit", minute: "2-digit", hour12: true, timeZone: zone });

export function formatTimestamp(value?: string | null) {
  return value ? dateTime.format(new Date(value)) : "—";
}

// Window dates represent Bogotá calendar days, not UTC instants.
export function formatWindowDate(value: string) {
  const [year, month, day] = value.split("-");
  return `${day}/${month}/${year}`;
}

export function formatScheduledTime(value: string) {
  return clock.format(new Date(`2000-01-01T${value}:00-05:00`));
}

export function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

export const counterColumns = [
  ["leidos", "Leídos"], ["insertados", "Insertados"], ["actualizados", "Actualizados"],
  ["sin_cambios", "Sin cambios"], ["con_error", "Con error"],
] as const;
