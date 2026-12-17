import type { ComponentProps } from "react";
import { Badge } from "@/components/ui/badge";
import { RETURN_STATUS_LABELS, type ReturnStatus } from "../../return-types";

const VARIANTS: Record<ReturnStatus, ComponentProps<typeof Badge>["variant"]> = {
  PENDIENTE: "warning", EN_GESTION: "info", REENVIADA: "info", ACEPTADA: "success", CERRADA: "neutral",
};

/** Status of a return; independent from the record's management and source statuses. */
export function ReturnStatusBadge({ status }: { status: ReturnStatus }) {
  return <Badge variant={VARIANTS[status]}>{RETURN_STATUS_LABELS[status]}</Badge>;
}
