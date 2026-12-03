import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { cn } from "@/utils/cn";
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon } from "@/icons";

export const MONTHS = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
];
const WEEKDAYS = ["Lu", "Ma", "Mi", "Ju", "Vi", "Sá", "Do"];
const YEARS_PER_PAGE = 12;

const pad = (n: number) => String(n).padStart(2, "0");
export const toIso = (y: number, m: number, d: number) => {
  const date = new Date(y, m, d);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};
export const parseIso = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return { y, m: m - 1, d };
};
const addDays = (iso: string, days: number) => {
  const { y, m, d } = parseIso(iso);
  return toIso(y, m, d + days);
};
const daysInMonth = (y: number, m: number) => new Date(y, m + 1, 0).getDate();
const pageBase = (y: number) => y - (y % YEARS_PER_PAGE);

const navButton =
  "grid size-9 place-items-center rounded-lg text-gray-600 transition-colors hover:bg-gray-100 hover:text-brand-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:pointer-events-none disabled:opacity-40 dark:text-gray-300 dark:hover:bg-white/5 dark:hover:text-brand-400";
const cell =
  "h-10 rounded-lg text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500 disabled:pointer-events-none disabled:text-gray-300 dark:disabled:text-gray-600";
const idle =
  "text-gray-700 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-white/5";
const active =
  "bg-brand-500 text-white hover:bg-brand-500 dark:hover:bg-brand-500";

type CalendarPanelProps = {
  /** ISO date or empty. */
  value: string;
  /** Latest selectable ISO date, or undefined. */
  max?: string;
  today: string;
  onSelect: (iso: string) => void;
  onClose: () => void;
};

/** Compact calendar with an integrated month/year selector (custom controls, no native selects). */
export function CalendarPanel({
  value,
  max,
  today,
  onSelect,
  onClose,
}: CalendarPanelProps) {
  const start = parseIso(value || today);
  const [view, setView] = useState({ y: start.y, m: start.m });
  const [focusIso, setFocusIso] = useState(value || today);
  const [picker, setPicker] = useState<"closed" | "month" | "year">("closed");
  const [draft, setDraft] = useState(view);
  const [firstYear, setFirstYear] = useState(0);
  const gridRef = useRef<HTMLDivElement>(null);
  const shouldFocus = useRef(true);
  const maxParts = max ? parseIso(max) : null;

  useEffect(() => {
    if (picker !== "closed" || !shouldFocus.current) return;
    shouldFocus.current = false;
    gridRef.current
      ?.querySelector<HTMLButtonElement>(`[data-iso="${focusIso}"]`)
      ?.focus();
  }, [focusIso, picker, view]);

  const showMonth = (y: number, m: number) => {
    const target = new Date(y, m, 1);
    const ny = target.getFullYear();
    const nm = target.getMonth();
    setView({ y: ny, m: nm });
    setFocusIso(toIso(ny, nm, Math.min(parseIso(focusIso).d, daysInMonth(ny, nm))));
  };
  const monthBeyondMax = (y: number, m: number) => {
    const t = new Date(y, m, 1);
    return (
      maxParts !== null &&
      (t.getFullYear() > maxParts.y ||
        (t.getFullYear() === maxParts.y && t.getMonth() > maxParts.m))
    );
  };

  const openPicker = () => {
    setDraft(view);
    setFirstYear(pageBase(view.y));
    setPicker("month");
  };
  const years = Array.from({ length: YEARS_PER_PAGE }, (_, i) => firstYear + i);

  const closePicker = () => {
    shouldFocus.current = true;
    setPicker("closed");
  };
  const apply = () => {
    const m = monthBeyondMax(draft.y, draft.m) && maxParts ? maxParts.m : draft.m;
    showMonth(draft.y, m);
    closePicker();
  };

  const offset = (new Date(view.y, view.m, 1).getDay() + 6) % 7;
  const gridStart = toIso(view.y, view.m, 1 - offset);
  const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  const isDisabled = (iso: string) => max !== undefined && iso > max;

  const moveFocus = (iso: string) => {
    if (isDisabled(iso)) return;
    const p = parseIso(iso);
    shouldFocus.current = true;
    setFocusIso(iso);
    setView({ y: p.y, m: p.m });
  };
  const onGridKey = (e: KeyboardEvent) => {
    const deltas: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
    };
    const k = e.key;
    const p = parseIso(focusIso);
    if (k in deltas) moveFocus(addDays(focusIso, deltas[k]));
    else if (k === "Home" || k === "End") {
      const weekday = (new Date(p.y, p.m, p.d).getDay() + 6) % 7;
      moveFocus(addDays(focusIso, k === "Home" ? -weekday : 6 - weekday));
    } else if (k === "PageUp" || k === "PageDown") {
      const t = new Date(p.y, p.m + (k === "PageUp" ? -1 : 1), 1);
      const day = Math.min(p.d, daysInMonth(t.getFullYear(), t.getMonth()));
      moveFocus(toIso(t.getFullYear(), t.getMonth(), day));
    } else return;
    e.preventDefault();
  };

  const onPanelKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    if (picker !== "closed") closePicker();
    else onClose();
  };

  return (
    <div
      role="dialog"
      aria-label="Calendario"
      onKeyDown={onPanelKey}
      className="relative w-full overflow-hidden rounded-xl border border-gray-200 bg-white p-3 text-gray-700 shadow-theme-lg dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200 dark:shadow-theme-xl"
    >
      <div className="grid grid-cols-[2.25rem_minmax(0,1fr)_2.25rem] items-center gap-1">
        <button
          type="button"
          className={navButton}
          aria-label="Mes anterior"
          onClick={() => showMonth(view.y, view.m - 1)}
        >
          <ChevronLeftIcon className="size-5" />
        </button>
        <button
          type="button"
          aria-haspopup="dialog"
          aria-expanded={picker !== "closed"}
          aria-label={`${MONTHS[view.m]} ${view.y}, elegir mes y año`}
          onClick={openPicker}
          className="mx-auto inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-gray-800 transition-colors hover:bg-gray-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 dark:text-white/90 dark:hover:bg-white/5"
        >
          {MONTHS[view.m]} {view.y}
          <ChevronDownIcon
            className={cn(
              "size-4 text-gray-500 transition-transform duration-200 dark:text-gray-400",
              picker !== "closed" && "rotate-180",
            )}
          />
        </button>
        <button
          type="button"
          className={navButton}
          aria-label="Mes siguiente"
          disabled={monthBeyondMax(view.y, view.m + 1)}
          onClick={() => showMonth(view.y, view.m + 1)}
        >
          <ChevronRightIcon className="size-5" />
        </button>
      </div>

      <div className="mt-2 grid grid-cols-7 text-center">
        {WEEKDAYS.map((w) => (
          <span
            key={w}
            className="py-1 text-xs font-medium text-gray-500 dark:text-gray-400"
          >
            {w}
          </span>
        ))}
      </div>
      <div
        ref={gridRef}
        role="grid"
        aria-label={`${MONTHS[view.m]} ${view.y}`}
        onKeyDown={onGridKey}
        className="grid grid-cols-7 gap-y-0.5"
      >
        {days.map((iso) => {
          const p = parseIso(iso);
          const selected = iso === value;
          return (
            <button
              key={iso}
              type="button"
              role="gridcell"
              data-iso={iso}
              tabIndex={iso === focusIso ? 0 : -1}
              disabled={isDisabled(iso)}
              aria-selected={selected}
              aria-current={iso === today ? "date" : undefined}
              onClick={() => onSelect(iso)}
              className={cn(
                cell,
                "h-9",
                selected
                  ? active
                  : cn(
                      idle,
                      p.m !== view.m && "text-gray-400 dark:text-gray-500",
                      iso === today &&
                        "bg-brand-50 font-semibold text-brand-600 ring-1 ring-brand-200 ring-inset dark:bg-brand-500/15 dark:text-brand-400 dark:ring-brand-500/30",
                    ),
              )}
            >
              {p.d}
            </button>
          );
        })}
      </div>

      {picker !== "closed" && (
        <div
          role="dialog"
          aria-label="Seleccionar mes y año"
          className="absolute inset-0 z-10 flex flex-col gap-3 bg-white p-3 dark:bg-gray-900"
        >
          <div
            role="tablist"
            className="grid grid-cols-2 rounded-lg bg-gray-100 p-0.5 dark:bg-gray-800"
          >
            {(["month", "year"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={picker === tab}
                onClick={() => setPicker(tab)}
                className={cn(
                  "h-8 rounded-md text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-brand-500",
                  picker === tab
                    ? "bg-white text-gray-900 shadow-theme-xs dark:bg-gray-900 dark:text-white"
                    : "text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200",
                )}
              >
                {tab === "month" ? "Mes" : "Año"}
              </button>
            ))}
          </div>

          <div role="tabpanel" className="min-h-0 flex-1">
            {picker === "month" ? (
              <div className="grid grid-cols-4 gap-1.5">
                {MONTHS.map((name, m) => (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={draft.m === m}
                    aria-label={name}
                    disabled={monthBeyondMax(draft.y, m)}
                    onClick={() => setDraft({ ...draft, m })}
                    className={cn(cell, draft.m === m ? active : idle)}
                  >
                    {name.slice(0, 3)}
                  </button>
                ))}
              </div>
            ) : (
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <button
                    type="button"
                    className={navButton}
                    aria-label="Años anteriores"
                    onClick={() => setFirstYear((y) => y - YEARS_PER_PAGE)}
                  >
                    <ChevronLeftIcon className="size-5" />
                  </button>
                  <span className="text-sm font-semibold text-gray-800 dark:text-white/90">
                    {years[0]} – {years[years.length - 1]}
                  </span>
                  <button
                    type="button"
                    className={navButton}
                    aria-label="Años siguientes"
                    disabled={
                      maxParts !== null && years[years.length - 1] >= maxParts.y
                    }
                    onClick={() => setFirstYear((y) => y + YEARS_PER_PAGE)}
                  >
                    <ChevronRightIcon className="size-5" />
                  </button>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {years.map((y) => (
                    <button
                      key={y}
                      type="button"
                      aria-pressed={draft.y === y}
                      disabled={maxParts !== null && y > maxParts.y}
                      onClick={() => setDraft({ ...draft, y })}
                      className={cn(cell, draft.y === y ? active : idle)}
                    >
                      {y}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 border-t border-gray-100 pt-3 dark:border-gray-800">
            <button
              type="button"
              onClick={closePicker}
              className="h-9 rounded-lg border border-gray-300 px-4 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={apply}
              className="h-9 rounded-lg bg-brand-500 px-4 text-sm font-medium text-white transition-colors hover:bg-brand-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
            >
              Aplicar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
