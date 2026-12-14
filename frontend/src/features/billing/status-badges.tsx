import { Badge } from "@/components/ui/badge";

/** Management status → Badge variant (TailAdmin "With Light Background"); values come from billing.estados_gestion. */
export const managementVariant = { Pendiente: "warning", Entregado: "success", Devuelto: "error", Anulado: "neutral", "No facturable": "neutral" } as const;

export function ManagementStatusBadge({ value }: { value: string }) {
  return <Badge variant={managementVariant[value as keyof typeof managementVariant] ?? "info"}>{value}</Badge>;
}

export function SourceStatusBadge({ value }: { value: string }) {
  return <Badge variant="info">{value}</Badge>;
}
