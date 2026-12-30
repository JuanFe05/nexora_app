import { useEffect, useState } from "react";
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList } from "@/components/ui/combobox";
import { listAssignableAdvisors } from "../../api/returns-api";
import type { ReturnAdvisor } from "../../return-types";
import { errorMessage } from "../../sync-format";

type Item = { value: string; label: string };

/** «Asesor asignado» as a searchable selector, for users who may reassign. */
export function ReassignAdvisorSelect({ value, currentName, onChange, onError, disabled }: {
  value: string; currentName?: string | null; onChange: (id: string) => void; onError: (message: string) => void; disabled: boolean;
}) {
  const [advisors, setAdvisors] = useState<ReturnAdvisor[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    listAssignableAdvisors(controller.signal).then(data => { if (!controller.signal.aborted) setAdvisors(data); })
      .catch(cause => { if (!controller.signal.aborted) onError(errorMessage(cause, "No se pudieron cargar los asesores.")); });
    return () => controller.abort();
  }, [onError]);
  const items: Item[] = advisors.map(advisor => ({ value: advisor.id, label: advisor.nombre }));
  const selected = items.find(item => item.value === value) ?? (value ? { value, label: currentName ?? "" } : null);
  return <div className="w-64 max-w-full text-start">
    <Combobox items={items} value={selected} disabled={disabled}
      isItemEqualToValue={(a: Item, b: Item) => a.value === b.value} itemToStringLabel={(item: Item) => item.label}
      onValueChange={(item: Item | null) => onChange(item?.value ?? "")}>
      <ComboboxInput aria-label="Asesor asignado" placeholder="Buscar asesor…" />
      <ComboboxContent>
        <ComboboxEmpty>No se encontraron asesores.</ComboboxEmpty>
        <ComboboxList>{(item: Item) => <ComboboxItem key={item.value} value={item}>{item.label}</ComboboxItem>}</ComboboxList>
      </ComboboxContent>
    </Combobox>
  </div>;
}
