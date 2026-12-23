import type { ComponentProps } from "react";
import { Badge } from "@/components/ui/badge";
import { RETURN_REVIEW_LABELS, type ReturnReviewStatus, RETURN_STATUS_LABELS, type ReturnStatus } from "../../return-types";

export function ReturnReviewBadge({ status }: { status?: ReturnReviewStatus }) {
  return <Badge className="inline-flex whitespace-nowrap" variant={status === "APROBADA" ? "success" : status === "PENDIENTE_REVISION" ? "warning" : "neutral"}>{status ? RETURN_REVIEW_LABELS[status] : "—"}</Badge>;
}

const VARIANTS: Record<ReturnStatus, ComponentProps<typeof Badge>["variant"]> = {
  PENDIENTE: "warning", EN_GESTION: "info", REENVIADA: "info", ACEPTADA: "success", REEMPLAZADA: "neutral", CANCELADA: "neutral",
};

/** Status of a return; independent from the record's management and source statuses. */
export function ReturnStatusBadge({ status }: { status: ReturnStatus }) {
  return <Badge variant={VARIANTS[status]}>{RETURN_STATUS_LABELS[status]}</Badge>;
}
