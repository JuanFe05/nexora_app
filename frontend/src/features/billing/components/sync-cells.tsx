import type { SyncEntityResult } from "../sync-types";

const statusStyles = {
  PENDING: ["Pendiente", "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-200"],
  RUNNING: ["En curso", "bg-blue-50 text-blue-800 dark:bg-blue-500/15 dark:text-blue-300"],
  SUCCESS: ["Exitosa", "bg-green-50 text-green-800 dark:bg-green-500/15 dark:text-green-300"],
  PARTIAL: ["Parcial", "bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300"],
  FAILED: ["Fallida", "bg-red-50 text-red-800 dark:bg-red-500/15 dark:text-red-300"],
  SKIPPED: ["Omitida", "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-200"],
} as const;

export function StatusBadge({ status }: { status: SyncEntityResult["estado"] }) {
  const [label, color] = statusStyles[status];
  return <span title={status} className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap ${color}`}>{label}</span>;
}

export function ErrorCell({ message }: { message: string | null }) {
  return message ? <span className="block max-w-56 truncate" title={message}>{message}</span> : "—";
}
