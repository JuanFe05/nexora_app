import { useState, type FormEvent } from "react";
import { DateField } from "@/components/shared/date-field";
import { MultiSelect, type MultiSelectValue } from "@/components/shared/multi-select";
import { ClearButton, ConsultButton } from "@/components/shared/query-actions";
import { Card } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { BillingStates } from "../use-billing-state-options";

/** Every filter is optional: "" and empty lists mean «not applied». */
export type RadicadorFilterValues = { fecha_inicial: string; fecha_final: string; numero: string; estado_origen: string[]; estado_gestion: string[] };

export const EMPTY_RADICADOR_FILTERS: RadicadorFilterValues = { fecha_inicial: "", fecha_final: "", numero: "", estado_origen: [], estado_gestion: [] };

type Props = {
  /** Identification field label: «Número de admisión» or «Número de transacción». */
  numberLabel: string;
  disabled?: boolean;
  states: BillingStates;
  onConsult: (filters: RadicadorFilterValues) => void;
  onClear: () => void;
};

const toOptions = (states: BillingStates["origen"]) => (states ?? []).map((state) => ({ value: state.id, label: state.nombre }));
const toIds = (values: MultiSelectValue[]) => values.map(String);

/** Query filters of the Radicador de Admisiones / Transacciones, laid out like Facturas Detalladas. Applied only on «Consultar». */
export function RadicadorFilters({ numberLabel, disabled, states, onConsult, onClear }: Props) {
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [numero, setNumero] = useState("");
  const [origin, setOrigin] = useState<MultiSelectValue[]>([]);
  const [management, setManagement] = useState<MultiSelectValue[]>([]);
  const [validate, setValidate] = useState(false);
  const endError = validate && start && end && end < start ? "La fecha final no puede ser anterior a la fecha inicial." : undefined;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setValidate(true);
    if (start && end && end < start) return;
    onConsult({ fecha_inicial: start, fecha_final: end, numero: numero.trim(), estado_origen: toIds(origin), estado_gestion: toIds(management) });
  }
  function clear() {
    setStart(""); setEnd(""); setNumero(""); setOrigin([]); setManagement([]); setValidate(false);
    onClear();
  }

  return (
    <Card>
      <h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">Filtros de consulta</h2>
      <form noValidate onSubmit={submit} aria-label="Filtros de consulta" className="space-y-5">
        <div className="grid min-w-0 grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
          <DateField id="billing-range-start" label="Fecha inicial" value={start} onChange={setStart} maxDate="today" />
          <DateField id="billing-range-end" label="Fecha final" value={end} onChange={setEnd} maxDate="today" error={endError} />
          <Field controlId="billing-number" className="min-w-0">
            <FieldLabel>{numberLabel}</FieldLabel>
            <Input id="billing-number" value={numero} maxLength={50} disabled={disabled} onChange={(event) => setNumero(event.target.value)} />
          </Field>
          <MultiSelect id="billing-state-origin" label="Estado de origen" placeholder="Seleccionar estados" options={toOptions(states.origen)}
            value={origin} onChange={setOrigin} loading={states.origen === null} />
          <MultiSelect id="billing-state-management" label="Estado de gestión" placeholder="Seleccionar estados" options={toOptions(states.gestion)}
            value={management} onChange={setManagement} loading={states.gestion === null} />
        </div>
        <div className="flex flex-wrap justify-end gap-3">
          <ClearButton onClear={clear} />
          <ConsultButton className="min-w-36" busy={disabled} busyLabel="Consultando…" />
        </div>
      </form>
    </Card>
  );
}
