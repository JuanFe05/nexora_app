import { Card } from "@/components/ui/card";
import type { ReturnDetail } from "../return-types";
import { ObservationText, ReasonBadges } from "./returns/return-detail-body";

export function SupportReturnPanel({ detail }: { detail: ReturnDetail }) {
  return <Card aria-label="Motivos y observación de la devolución">
    <h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">Motivos y observación de la devolución</h2>
    <ReasonBadges detail={detail} />
    <ObservationText detail={detail} fallback="—" />
  </Card>;
}
