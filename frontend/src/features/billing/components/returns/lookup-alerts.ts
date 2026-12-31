import type { ReturnLookup } from "../../return-types";

export type LookupAlert = { variant: "info" | "warning"; message: string };

export const NO_SUPPORTS_MESSAGE = "El registro no tiene soportes enviados que puedan ser revisados.";
export const NO_SENDER_MESSAGE = "No se pudo identificar al asesor responsable.";
export const INVOICED_MESSAGE = "Este registro ya está facturado. No es posible registrar una devolución.";

/** Validity facts derived from a lookup, shared by the alert and the create gate. */
export function lookupState(record: ReturnLookup | null) {
  const invoiced = Boolean(record?.numero_factura?.trim()) || Boolean(record?.bloqueo && /facturad[oa]/i.test(record.bloqueo));
  const noSupports = Boolean(record && (!record.soportes.length || !record.fecha_entrega_soportes));
  const noSender = Boolean(record && !record.usuario_envia?.trim());
  return { invoiced, noSupports, noSender };
}

/**
 * The single warning for a lookup, by priority of the main reason.
 * The backend's `bloqueo` already carries the same supports/invoice reasons, so a local
 * alert for those is never added on top of it, and the advisor warning only applies when
 * supports exist (without supports there is no sender to identify).
 */
export function primaryLookupAlert(record: ReturnLookup | null): LookupAlert | null {
  if (!record) return null;
  const { invoiced, noSupports, noSender } = lookupState(record);
  if (record.bloqueo) return { variant: "warning", message: record.bloqueo };
  if (invoiced) return { variant: "warning", message: INVOICED_MESSAGE };
  if (noSupports) return { variant: "info", message: NO_SUPPORTS_MESSAGE };
  if (noSender) return { variant: "warning", message: NO_SENDER_MESSAGE };
  return null;
}
