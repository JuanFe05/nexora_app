import { Badge } from "@/components/ui/badge";

/** Management status → Badge variant (TailAdmin "With Light Background"); values come from billing.estados_gestion. */
export const managementVariant = { Pendiente: "warning", Entregado: "success", Devuelto: "error", "Pendiente de revisión": "info", "Pendiente devolución": "warning", Anulado: "neutral", "No facturable": "neutral" } as const;

export function ManagementStatusBadge({ value }: { value: string }) {
  return <Badge variant={managementVariant[value as keyof typeof managementVariant] ?? "info"}>{value}</Badge>;
}

/** Origin status (ABIERTO, CERRADO, DEVUELTO, FACTURADO); unknown values keep the neutral info tone. */
export const sourceVariant = { ABIERTO: "info", CERRADO: "neutral", DEVUELTO: "error", FACTURADO: "success" } as const;

export function SourceStatusBadge({ value }: { value: string }) {
  return <Badge variant={sourceVariant[value.trim().toUpperCase() as keyof typeof sourceVariant] ?? "info"}>{value}</Badge>;
}
