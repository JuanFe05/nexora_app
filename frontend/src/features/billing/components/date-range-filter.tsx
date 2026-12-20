import { useState, type FormEvent } from "react";
import { DateField } from "@/components/shared/date-field";
import { ConsultButton } from "@/components/shared/query-actions";
import { Field, FieldLabel } from "@/components/ui/field";
import { bogotaDay } from "../format-datetime";
import { StateSelect } from "./state-select";
import type { BillingStates } from "../use-billing-state-options";

/** Period plus optional state ids; "" or undefined means «Todos». Applied only on «Consultar». */
export type DateRange = { fecha_inicial: string; fecha_final: string; estado_origen?: string; estado_gestion?: string };

type Props = { initial: DateRange; disabled?: boolean; states: BillingStates; onApply: (range: DateRange) => void };

/** Period and state selectors for the Admisiones and Transacciones tables; applies only on «Consultar». */
export function DateRangeFilter({ initial, disabled, states, onApply }: Props) {
  const [start, setStart] = useState(initial.fecha_inicial);
  const [end, setEnd] = useState(initial.fecha_final);
  const [origin, setOrigin] = useState(initial.estado_origen ?? "");
  const [management, setManagement] = useState(initial.estado_gestion ?? "");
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
    onApply({ fecha_inicial: start, fecha_final: end, estado_origen: origin, estado_gestion: management });
  }

  return (
    <form noValidate onSubmit={submit} aria-label="Periodo de consulta"
      className="grid w-full shrink-0 grid-cols-1 items-start gap-4 rounded-2xl border border-gray-200 bg-white p-4 sm:grid-cols-2 xl:grid-cols-[repeat(4,minmax(0,1fr))_auto] dark:border-gray-800 dark:bg-white/3">
      <DateField id="billing-range-start" label="Fecha inicial" value={start} onChange={setStart} error={startError} maxDate={today} required />
      <DateField id="billing-range-end" label="Fecha final" value={end} onChange={setEnd} error={endError} maxDate={today} required />
      <StateSelect id="billing-state-origin" label="Estado de origen" value={origin} options={states.origen}
        onChange={setOrigin} disabled={disabled} />
      <StateSelect id="billing-state-management" label="Estado de gestión" value={management} options={states.gestion}
        onChange={setManagement} disabled={disabled} />
      {/* The invisible label reserves the same height as the other fields, so the button lines up with the controls even when a date shows an error. */}
      <Field className="min-w-0 sm:col-span-2 xl:col-span-1">
        <FieldLabel aria-hidden="true" className="invisible">&nbsp;</FieldLabel>
        <ConsultButton disabled={disabled} className="w-full xl:w-auto" />
      </Field>
    </form>
  );
}
