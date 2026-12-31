import type { ReactNode } from "react";
import { FileText } from "lucide-react";
import { cn } from "@/utils";

export type InfoItem = [string, ReactNode];

/** Card with a discreet tinted header: one icon, title and optional short description. */
export function Panel({ id, title, description, icon, className, children, "aria-label": ariaLabel }: {
  id: string; title: string; description?: string; icon: ReactNode; className?: string; children: ReactNode; "aria-label"?: string;
}) {
  return <section aria-labelledby={ariaLabel ? undefined : id} aria-label={ariaLabel} className={cn("flex min-w-0 flex-col overflow-hidden rounded-xl border border-gray-200 bg-white shadow-theme-xs dark:border-gray-800 dark:bg-white/3", className)}>
    <div className="flex items-center gap-3 border-b border-gray-100 bg-gray-50 px-6 py-3.5 dark:border-gray-800 dark:bg-white/3">
      <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-500 dark:bg-brand-500/15 dark:text-brand-400">{icon}</span>
      <div className="min-w-0">
        <h3 id={id} className="text-sm font-semibold text-gray-800 dark:text-white/90">{title}</h3>
        {description && <p className="text-xs text-gray-500 dark:text-gray-400">{description}</p>}
      </div>
    </div>
    {children}
  </section>;
}

/** Label/value rows with subtle dividers: two columns when the component itself is wide enough, one otherwise. */
export function RecordRows({ items }: { items: InfoItem[] }) {
  return <div className="@container min-w-0">
    <dl className="grid min-w-0 grid-cols-1 gap-x-10 text-sm @2xl:grid-cols-2">
      {items.map(([term, value]) => <div key={term} className="flex min-w-0 items-start justify-between gap-4 border-b border-gray-100 py-2.5 dark:border-gray-800">
        <dt className="max-w-[55%] text-gray-500 dark:text-gray-400">{term}:</dt>
        <dd className="min-w-0 break-words text-end font-medium text-gray-800 dark:text-white/90">{value || "—"}</dd>
      </div>)}
    </dl>
  </div>;
}

/** «Información del registro» of an admission or transaction: the standard presentation across modules. */
export function RecordInformationCard({ id, items, className, children }: {
  id: string; items: InfoItem[]; className?: string;
  /** Shown instead of the rows while there is nothing to list. */
  children?: ReactNode;
}) {
  return <Panel id={id} title="Información del registro" description="Datos de la admisión o transacción." icon={<FileText className="size-4" />} className={cn("shrink-0", className)}>
    {items.length ? <div className="px-6 py-2"><RecordRows items={items} /></div> : children}
  </Panel>;
}
