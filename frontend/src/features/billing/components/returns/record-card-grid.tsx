import type { ReactNode } from "react";
import { useId } from "react";
import { CalendarIcon, RefreshCwIcon, UsersIcon } from "@/icons";
import { CircleAlertIcon } from "@/icons/circle-alert";
import { GROUP, type InfoItem } from "./return-dialog-presentation";

const fieldIcons: Record<string, ReactNode> = {
  "Tipo de registro": <CircleAlertIcon className="size-5" />,
  "Número de admisión o transacción": <CircleAlertIcon className="size-5" />,
  "Número": <CircleAlertIcon className="size-5" />,
  "Paciente": <UsersIcon className="size-5" />,
  "Documento de identificación": <CircleAlertIcon className="size-5" />,
  "Empresa / EPS": <UsersIcon className="size-5" />,
  "Fecha del registro": <CalendarIcon className="size-5" />,
  "Fecha de admisión": <CalendarIcon className="size-5" />,
  "Estado de origen": <RefreshCwIcon className="size-5" />,
  "Estado de gestión": <RefreshCwIcon className="size-5" />,
  "Número de factura": <CircleAlertIcon className="size-5" />,
};

/** Estados muestran un indicador de color: el valor ya llega coloreado desde su badge. */
const statusTerms = new Set(["Estado de origen", "Estado de gestión"]);

/**
 * Información del registro en tarjetas: encabezado de sección integrado + cuadrícula de 4 columnas.
 * Reutilizable para admisiones y transacciones; recibe los datos ya resueltos (sin lógica nueva).
 */
export function RecordCardGrid({ title, items }: { title: string; items: InfoItem[] }) {
  const titleId = useId();
  return (
    <section className={GROUP} aria-labelledby={titleId}>
      <h3 id={titleId} className="text-sm font-semibold text-gray-800 dark:text-white/90">{title}</h3>
      <dl className="grid min-w-0 grid-cols-1 gap-3 text-sm sm:grid-cols-2 xl:grid-cols-4">
        {items.map(([term, value]) => {
          const isStatus = statusTerms.has(term);
          return (
            <div key={term} className="flex min-w-0 items-start gap-3 rounded-xl border border-gray-200 bg-gray-50 p-4 dark:border-gray-800 dark:bg-white/2">
              <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-500 dark:bg-brand-500/15 dark:text-brand-400">
                {fieldIcons[term] ?? <CircleAlertIcon className="size-5" />}
              </span>
              <div className="min-w-0">
                <dt className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                  {isStatus && <span aria-hidden="true" className="size-2 rounded-full bg-gray-400" />}
                  {term}
                </dt>
                <dd className="mt-1 break-words font-semibold text-gray-800 dark:text-white/90">{value || "—"}</dd>
              </div>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
