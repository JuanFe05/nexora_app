import { useState, type FormEvent } from "react";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { RECORD_KINDS, type RecordKind } from "../support-types";

type Props = {
  searching: boolean;
  onSearch: (kind: RecordKind, number: string) => void;
  onClear: () => void;
};

/** Always-rendered 16 px slot in the label row: the warning icon appears here, so nothing shifts. */
function ErrorSlot({ id, message }: { id: string; message?: string }) {
  return (
    <span className="flex size-4 shrink-0 items-center justify-center">
      <span id={id} role={message ? "alert" : undefined} className="sr-only">{message}</span>
      {message && (
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger render={<button type="button" />} aria-label={message}
              className="flex size-4 items-center justify-center rounded text-amber-500 focus-visible:outline-2 focus-visible:outline-brand-500 dark:text-amber-400">
              <TriangleAlert aria-hidden="true" className="size-4" />
            </TooltipTrigger>
            <TooltipContent>{message}</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      )}
    </span>
  );
}

function FieldHeader({ htmlFor, label, errorId, message }: { htmlFor: string; label: string; errorId: string; message?: string }) {
  return (
    <div className="flex h-5 items-center justify-between gap-2">
      <label htmlFor={htmlFor} className="truncate text-sm font-medium text-gray-700 dark:text-gray-300">{label}</label>
      <ErrorSlot id={errorId} message={message} />
    </div>
  );
}

/**
 * Record search card, aligned to the right as one compact group. Fixed widths, labels above the
 * controls and a reserved error slot in each label row (icon + tooltip): validation never moves
 * anything. No icons in the buttons or fields and no absolute positioning.
 */
export function SupportSearchCard({ searching, onSearch, onClear }: Props) {
  const [kind, setKind] = useState<RecordKind | "">("");
  const [number, setNumber] = useState("");
  const [errors, setErrors] = useState<{ kind?: string; number?: string }>({});

  function submit(event: FormEvent) {
    event.preventDefault();
    if (searching) return;
    const next = {
      kind: kind ? undefined : "Seleccione el tipo de registro.",
      number: number.trim() ? undefined : "Ingrese el número de admisión o transacción.",
    };
    setErrors(next);
    if (next.kind || next.number || !kind) return;
    onSearch(kind, number.trim());
  }

  function clear() {
    setKind("");
    setNumber("");
    setErrors({});
    onClear();
  }

  return (
    <Card>
      <form role="search" aria-label="Buscar registro" onSubmit={submit} noValidate
        className="flex flex-col gap-4 md:flex-row md:flex-wrap md:items-end lg:flex-nowrap">
        <div className="flex w-full flex-col gap-1.5 md:w-[260px] md:shrink-0">
          <FieldHeader htmlFor="support-kind" label="Tipo de registro" errorId="support-kind-error" message={errors.kind} />
          <Select value={kind} items={RECORD_KINDS} disabled={searching}
            onValueChange={(value) => { setKind((value as RecordKind) ?? ""); setErrors((current) => ({ ...current, kind: undefined })); }}>
            <SelectTrigger id="support-kind" aria-invalid={Boolean(errors.kind)} aria-describedby="support-kind-error" className="h-11 w-full">
              <SelectValue placeholder="Seleccione..." />
            </SelectTrigger>
            <SelectContent>
              {RECORD_KINDS.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="flex w-full min-w-0 flex-col gap-1.5 md:min-w-64 md:flex-1">
          <FieldHeader htmlFor="support-number" label="Número de admisión o transacción" errorId="support-number-error" message={errors.number} />
          <Input id="support-number" value={number} disabled={searching} inputMode="numeric" pattern="[0-9]*" maxLength={50}
            aria-invalid={Boolean(errors.number)} aria-describedby="support-number-error" placeholder="Ej: 79964"
            onChange={(event) => { setNumber(event.target.value.replace(/\D/g, "")); setErrors((current) => ({ ...current, number: undefined })); }} />
        </div>
        <Button type="submit" size="lg" disabled={searching} aria-busy={searching} className="w-full justify-center md:w-[170px] md:shrink-0">
          {searching && <Spinner />}
          Buscar
        </Button>
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger render={<span className="block w-full md:w-[165px] md:shrink-0" />}>
              <Button type="button" size="lg" disabled={searching} onClick={clear}
                className="w-full justify-center bg-gray-800 text-white hover:bg-gray-700 dark:bg-white/10 dark:text-white dark:hover:bg-white/15">
                Limpiar
              </Button>
            </TooltipTrigger>
            <TooltipContent>Limpiar búsqueda</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </form>
    </Card>
  );
}
