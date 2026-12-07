import { useState, type FormEvent } from "react";
import { DateField } from "@/components/shared/date-field";
import { Button } from "@/components/ui/button";
import { bogotaDay } from "../format-datetime";

export type DateRange = { fecha_inicial: string; fecha_final: string };

type Props = { initial: DateRange; disabled?: boolean; onApply: (range: DateRange) => void };

/** Start/end day selector for the Admisiones and Transacciones tables; applies only on «Consultar». */
export function DateRangeFilter({ initial, disabled, onApply }: Props) {
  const [start, setStart] = useState(initial.fecha_inicial);
  const [end, setEnd] = useState(initial.fecha_final);
  const [validate, setValidate] = useState(false);
  // Records cannot exist in the future: today (Bogotá) is the latest selectable day.
  const [today] = useState(() => bogotaDay());
  const startError = validate && !start ? "La fecha inicial es obligatoria."
    : validate && start > today ? "La fecha inicial no puede ser futura." : undefined;
  const endError = validate && !end ? "La fecha final es obligatoria."
    : validate && end > today ? "La fecha final no puede ser futura."
    : validate && start && end < start ? "La fecha final no puede ser anterior a la fecha inicial." : undefined;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setValidate(true);
    if (!start || !end || end < start || start > today || end > today) return;
    onApply({ fecha_inicial: start, fecha_final: end });
  }

  return (
    <form noValidate onSubmit={submit} aria-label="Periodo de consulta"
      className="flex shrink-0 flex-wrap items-start gap-4 rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-white/3">
      <div className="w-full sm:w-56"><DateField id="billing-range-start" label="Fecha inicial" value={start} onChange={setStart} error={startError} maxDate={today} required /></div>
      <div className="w-full sm:w-56"><DateField id="billing-range-end" label="Fecha final" value={end} onChange={setEnd} error={endError} maxDate={today} required /></div>
      <Button type="submit" disabled={disabled} className="sm:mt-7">Consultar</Button>
    </form>
  );
}
