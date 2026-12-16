import { RETURN_STATUS_LABELS, type ReturnStatus } from "../../return-types";

const TONES: Record<ReturnStatus, string> = {
  PENDIENTE: "bg-warning-50 text-warning-700 dark:bg-warning-500/15 dark:text-warning-400",
  EN_GESTION: "bg-blue-light-50 text-blue-light-700 dark:bg-blue-light-500/15 dark:text-blue-light-400",
  REENVIADA: "bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-400",
  ACEPTADA: "bg-success-50 text-success-700 dark:bg-success-500/15 dark:text-success-400",
  CERRADA: "bg-gray-100 text-gray-700 dark:bg-white/5 dark:text-gray-300",
};

/** Status of a return; independent from the record's management and source statuses. */
export function ReturnStatusBadge({ status }: { status: ReturnStatus }) {
  return <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${TONES[status]}`}>{RETURN_STATUS_LABELS[status]}</span>;
}
