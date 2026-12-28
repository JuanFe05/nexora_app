import { useRef, useState } from "react";
import { CircleCheck, FileText, Trash2, Upload } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/utils";
import type { FileImportItem, FileImportSlot } from "./types";
import { SelectedFileCard } from "./selected-file-card";
import { fileExtension, slotHint } from "./validation";

export type FileImportCardProps = {
  existing?: { name: string; detail?: string };
  correctionLabels?: boolean;
  slot: FileImportSlot;
  items: readonly FileImportItem[];
  /** The whole component is busy or disabled. */
  locked: boolean;
  onAdd: (slotId: string, files: File[]) => void;
  onRemove: (id: string) => void;
  onRetry?: (item: FileImportItem) => void;
  /** Replaces one file of a multi-file slot (single-file slots replace through `onAdd`). */
  onReplace?: (id: string, file: File) => void;
  /** Removes the whole card (only offered when `slot.removable`). */
  onRemoveSlot?: (slotId: string) => void;
};

const states = {
  empty: { text: "Sin archivo", variant: "neutral" },
  validating: { text: "Validando", variant: "info" },
  selected: { text: "Archivo seleccionado", variant: "info" },
  uploading: { text: "Cargando", variant: "brand" },
  success: { text: "Cargado correctamente", variant: "success" },
  invalid: { text: "Error de validación", variant: "error" },
  failed: { text: "Error de procesamiento", variant: "error" },
} as const;

function cardState(items: readonly FileImportItem[]): keyof typeof states {
  if (items.some((item) => item.status === "invalid")) return "invalid";
  if (items.some((item) => item.status === "failed")) return "failed";
  if (items.some((item) => item.status === "uploading")) return "uploading";
  if (items.some((item) => item.validating)) return "validating";
  if (items.length && items.every((item) => item.status === "success")) return "success";
  return items.length ? "selected" : "empty";
}

/** One upload area: dashed drop zone while empty, informative file tiles once files are selected. */
export function FileImportCard({ existing, correctionLabels, slot, items, locked, onAdd, onRemove, onRetry, onReplace, onRemoveSlot }: FileImportCardProps) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const maxFiles = slot.maxFiles ?? 1;
  const single = maxFiles <= 1;
  const state = states[cardState(items)];
  const disabled = locked || Boolean(slot.disabled);
  const full = items.filter((item) => item.status !== "invalid").length >= maxFiles;
  const showZone = single ? items.length === 0 && !existing : !full;
  const correctionText = { selected: "Listo para enviar", success: "Reemplazado", failed: "Error de carga", uploading: "Cargando", invalid: "Error de validación" } as const;
  const hintId = slot.hideHint ? undefined : `file-import-${slot.id}-hint`;
  const accept = slot.accept.join(",");
  const inputLabel = slot.inputLabel ?? `Archivo de ${slot.title}`;
  const selectLabel = slot.selectLabel ?? `Seleccionar archivo para ${slot.title}`;

  function pick(files: FileList | File[] | null | undefined) {
    if (disabled || !files || files.length === 0) return;
    onAdd(slot.id, Array.from(files));
    if (input.current) input.current.value = "";
  }

  // Requirement-labelled support slots use compact result presentation; imports and corrections retain their defaults.
  const supportResults = slot.required !== undefined && !correctionLabels;
  const result = supportResults && ["failed", "invalid", "success"].includes(cardState(items));
  const invalid = state.variant === "error";
  return (
    <section aria-label={slot.ariaLabel ?? slot.title} data-state={cardState(items)} className={cn(result && "box-border", "flex min-w-0 flex-col gap-4 rounded-2xl border bg-white p-4 shadow-theme-xs sm:p-5 dark:bg-gray-900/40", invalid ? "border-red-300 dark:border-red-500/50" : state.variant === "success" ? result ? "border-green-200 dark:border-green-500/30" : "border-green-300 dark:border-green-500/40" : "border-gray-200 dark:border-gray-800")}>
      <header className={cn("flex items-start gap-3", result && "min-w-0 flex-wrap")}>
        <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-500 dark:bg-brand-500/10 dark:text-brand-400 [&_svg]:size-5">{slot.icon ?? <FileText />}</span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-gray-800 dark:text-white/90">{slot.title}{slot.required !== undefined && <span className="ms-2 text-xs font-normal text-gray-500 dark:text-gray-400">({slot.required ? "Obligatorio" : "Opcional"})</span>}</h3>
          {slot.subtitle && <p className="text-xs text-gray-500 dark:text-gray-400">{slot.subtitle}</p>}
          {!slot.hideHint && <p id={hintId} className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{slotHint(slot)}</p>}
        </div>
        {result && <Badge variant={invalid ? "error" : "success"} className="shrink-0 gap-1.5">{!invalid && <CircleCheck aria-hidden="true" className="size-3.5" />}{invalid ? "Error" : "Enviado"}</Badge>}
        {items.length === 0 && !existing && <Badge variant={state.variant} className="shrink-0">{state.text}</Badge>}
        {slot.removable && onRemoveSlot && (
          <Button type="button" variant="ghost" size="icon-sm" className="-mt-1 -me-1 shrink-0 rounded-full text-gray-400 hover:text-red-600 dark:hover:text-red-400" disabled={locked} aria-label={`Eliminar categoría ${slot.title}`} title="Eliminar categoría" onClick={() => onRemoveSlot(slot.id)}><Trash2 aria-hidden="true" /></Button>
        )}
      </header>
      <input ref={input} type="file" accept={accept} multiple={!single} aria-label={inputLabel} aria-describedby={hintId} disabled={disabled} tabIndex={-1} className="sr-only" onChange={(event) => pick(event.target.files)} />
      {existing && items.length === 0 && <ul className="flex flex-col gap-2.5"
        onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); pick(event.dataTransfer.files); }}>
        <SelectedFileCard name={existing.name} extension={fileExtension(existing.name)} status="success"
          storedMetadata={existing.detail ?? ""} statusLabel="Archivo recibido" replacementOnly
          accept={slot.accept} locked={disabled} onRemove={() => undefined}
          onReplace={file => pick([file])} replaceLabel={`Reemplazar archivo de ${slot.title}`} />
      </ul>}
      {showZone && (
        <div
          role="group"
          aria-label={`Zona de carga de ${slot.title}`}
          aria-describedby={hintId}
          aria-disabled={disabled}
          onDragOver={(event) => { event.preventDefault(); if (!disabled) setDragging(true); }}
          onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
          onDrop={(event) => { event.preventDefault(); setDragging(false); pick(event.dataTransfer.files); }}
          className={cn("flex flex-1 flex-col items-center justify-center gap-2.5 rounded-xl border-2 border-dashed px-4 py-5 text-center transition-colors", items.length === 0 && "min-h-40",
            disabled ? "cursor-not-allowed border-gray-200 bg-gray-50 opacity-60 dark:border-gray-700 dark:bg-gray-800/40" : dragging ? "border-brand-500 bg-brand-50 dark:bg-brand-500/10" : "border-gray-300 bg-gray-50/50 hover:border-brand-400 hover:bg-brand-50/50 dark:border-gray-700 dark:bg-gray-800/20 dark:hover:bg-brand-500/5")}
        >
          <Upload aria-hidden="true" className="size-6 text-gray-400 dark:text-gray-500" />
          <p className="text-sm font-medium text-gray-600 dark:text-gray-300">{dragging && !disabled ? "Suelta el archivo aquí" : single ? "Arrastra y suelta tu archivo aquí" : "Arrastra y suelta tus archivos aquí"}</p>
          <Button type="button" variant="outline" size="sm" className="min-w-44" disabled={disabled} aria-label={selectLabel} aria-describedby={hintId} onClick={() => input.current?.click()}>{single || items.length === 0 ? "Seleccionar archivo" : "Agregar archivo"}</Button>
        </div>
      )}
      {items.length > 0 && (
        <ul className={cn("flex flex-col gap-2.5", result && "min-w-0 box-border")}>
          {items.map((item) => (
            <SelectedFileCard key={item.id} supportResult={supportResults} name={item.file.name} extension={fileExtension(item.file.name)} size={item.file.size} statusLabel={correctionLabels ? correctionText[item.status] : slot.statusLabels?.[item.validating ? "validating" : item.status]} status={item.validating ? "validating" : item.status} message={item.message} detail={item.detail} progress={item.progress}
              accept={slot.accept} locked={locked} fluidActions={slot.fluidActions} onRemove={() => onRemove(item.id)} onRetry={onRetry ? () => onRetry(item) : undefined}
              onReplace={single ? (file) => onAdd(slot.id, [file]) : onReplace ? (file) => onReplace(item.id, file) : undefined}
              replaceLabel={single ? `Reemplazar archivo de ${slot.title}` : undefined} />
          ))}
        </ul>
      )}
    </section>
  );
}
