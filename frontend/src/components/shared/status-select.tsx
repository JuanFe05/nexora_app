import { ShieldCheck } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export type BinaryStatus = "activo" | "inactivo";

/** Single source of the Activo/Inactivo options; values match the backend contract. */
export const STATUS_ITEMS: { value: BinaryStatus; label: string }[] = [
  { value: "activo", label: "Activo" },
  { value: "inactivo", label: "Inactivo" },
];

/** Maps a boolean `activo` flag to the selector value (anything but `false` is active). */
export const statusFromActive = (active?: boolean | null): BinaryStatus => (active === false ? "inactivo" : "activo");

type StatusSelectProps = {
  value: string;
  onValueChange: (value: BinaryStatus) => void;
  id?: string;
  disabled?: boolean;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
};

/**
 * Shared Activo/Inactivo selector for every binary-status form in NEXORA.
 * Change its look or behavior here only; do not use it for business-flow states.
 * @example <StatusSelect id="x-estado" value={estado} onValueChange={setEstado} />
 */
export function StatusSelect({ value, onValueChange, id, disabled, ...aria }: StatusSelectProps) {
  return (
    <Select value={value} items={STATUS_ITEMS} disabled={disabled}
      onValueChange={next => { if (next === "activo" || next === "inactivo") onValueChange(next); }}>
      <SelectTrigger id={id} aria-label="Estado" className="h-11 w-full" {...aria}>
        <ShieldCheck aria-hidden="true" className="size-4 shrink-0 text-gray-400 dark:text-gray-500" />
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {STATUS_ITEMS.map(item => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}
