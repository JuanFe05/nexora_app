import type { ReactNode } from "react";
import { CalendarIcon, RefreshCwIcon, UsersIcon } from "@/icons";
import { CircleAlertIcon } from "@/icons/circle-alert";
export { ReasonBadgeList } from "./return-detail-body";

export const GROUP = "space-y-3 rounded-xl border border-gray-200 p-4 dark:border-gray-800";
export type InfoItem = [string, ReactNode];

/** Icon per data label; unknown labels fall back to a generic record icon. */
const fieldIcons: Record<string, ReactNode> = {
  "Número": <CircleAlertIcon className="size-5" />,
  "Paciente": <UsersIcon className="size-5" />,
  "Documento de identificación": <CircleAlertIcon className="size-5" />,
  "Empresa / EPS": <UsersIcon className="size-5" />,
  "Fecha de admisión": <CalendarIcon className="size-5" />,
  "Estado de origen": <RefreshCwIcon className="size-5" />,
  "Estado de gestión": <RefreshCwIcon className="size-5" />,
  "Número de factura": <CircleAlertIcon className="size-5" />,
};

/** Color indicator per known status label: green = ok, amber = pending, red = alert, neutral otherwise. */
function statusTone(term: string): "success" | "warning" | "error" | "neutral" {
  if (term === "Estado de origen" || term === "Estado de gestión") return "neutral";
  return "neutral";
}

const toneClasses = {
  success: "bg-green-500",
  warning: "bg-amber-500",
  error: "bg-red-500",
  neutral: "bg-gray-400",
} as const;

export function RecordInfoGrid({ items, columns = 4 }: { items: InfoItem[]; columns?: 3 | 4 }) {
  return <dl className={`grid min-w-0 grid-cols-1 gap-3 text-sm sm:grid-cols-2 ${columns === 3 ? "xl:grid-cols-3" : "xl:grid-cols-4"}`}>
    {items.map(([term, value]) => {
      const tone = toneClasses[statusTone(term)];
      return <div key={term} className="flex min-w-0 items-start gap-3 rounded-xl border border-gray-200 bg-gray-50 p-4 dark:border-gray-800 dark:bg-white/2">
        <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-500 dark:bg-brand-500/15 dark:text-brand-400">
          {fieldIcons[term] ?? <CircleAlertIcon className="size-5" />}
        </span>
        <div className="min-w-0">
          <dt className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
            <span aria-hidden="true" className={`size-2 rounded-full ${tone}`} />
            {term}
          </dt>
          <dd className="mt-1 break-words font-semibold text-gray-800 dark:text-white/90">{value || "—"}</dd>
        </div>
      </div>;
    })}
  </dl>;
}

export function SummaryBlock({ label, children }: { label: string; children: ReactNode }) {
  return <div className="min-w-0 space-y-1.5 rounded-lg bg-gray-50 p-4 dark:bg-white/5"><div className="text-xs font-medium text-gray-500 dark:text-gray-400">{label}</div><div className="min-w-0 text-sm text-gray-800 dark:text-white/90">{children}</div></div>;
}

export function ReturnDialogSection({ title, children }: { title: string; children: ReactNode }) {
  return <section className={GROUP}><h3 className="text-sm font-semibold text-gray-800 dark:text-white/90">{title}</h3>{children}</section>;
}
