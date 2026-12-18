import type { ReactNode } from "react";
export { ReasonBadgeList } from "./return-detail-body";

export const GROUP = "space-y-3 rounded-xl border border-gray-200 p-4 dark:border-gray-800";
export type InfoItem = [string, ReactNode];

export function RecordInfoGrid({ items }: { items: InfoItem[] }) {
  return <dl className="grid min-w-0 grid-cols-1 gap-x-6 gap-y-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
    {items.map(([term, value]) => <div key={term} className="min-w-0 space-y-1">
      <dt className="text-xs font-medium text-gray-500 dark:text-gray-400">{term}</dt>
      <dd className="break-words font-medium text-gray-800 dark:text-white/90">{value || "—"}</dd>
    </div>)}
  </dl>;
}

export function SummaryBlock({ label, children }: { label: string; children: ReactNode }) {
  return <div className="min-w-0 space-y-1.5 rounded-lg bg-gray-50 p-4 dark:bg-white/5"><div className="text-xs font-medium text-gray-500 dark:text-gray-400">{label}</div><div className="min-w-0 text-sm text-gray-800 dark:text-white/90">{children}</div></div>;
}

export function ReturnDialogSection({ title, children }: { title: string; children: ReactNode }) {
  return <section className={GROUP}><h3 className="text-sm font-semibold text-gray-800 dark:text-white/90">{title}</h3>{children}</section>;
}
