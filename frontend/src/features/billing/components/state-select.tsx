import { Field, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

/** Sentinel for «Todos»: the Select needs a non-empty value; the filter itself omits the parameter. */
export const ALL_STATES = "todos";

export type StateOption = { id: string; nombre: string };

type Props = {
  id: string;
  label: string;
  /** Selected state id, or "" for «Todos». */
  value: string;
  /** null while the options load; the selector stays disabled until then. */
  options: StateOption[] | null;
  onChange: (value: string) => void;
  disabled?: boolean;
};

/** State selector for the Radicador filters; its options come from the system catalogs. */
export function StateSelect({ id, label, value, options, onChange, disabled }: Props) {
  const items = [
    { value: ALL_STATES, label: "Todos" },
    ...(options ?? []).map((option) => ({ value: option.id, label: option.nombre })),
  ];
  return (
    <Field controlId={id} className="min-w-0">
      <FieldLabel>{label}</FieldLabel>
      <Select value={value || ALL_STATES} items={items} disabled={disabled || options === null}
        onValueChange={(next) => { if (next) onChange(next === ALL_STATES ? "" : next); }}>
        <SelectTrigger id={id} aria-label={label} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}
        </SelectContent>
      </Select>
    </Field>
  );
}
