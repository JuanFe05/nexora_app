import { useRef, useState } from "react";
import { FileText, Upload, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/utils";
import { formatSize, type SelectedFile, type SupportTypeCode } from "../support-types";

type Props = {
  code: SupportTypeCode;
  label: string;
  multiple: boolean;
  items: SelectedFile[];
  disabled: boolean;
  onAdd: (code: SupportTypeCode, files: File[]) => void;
  onRemove: (id: string) => void;
};

const states = {
  empty: { text: "Sin archivo", variant: "neutral" },
  selected: { text: "Archivo seleccionado", variant: "info" },
  uploading: { text: "Procesando", variant: "brand" },
  sent: { text: "Enviado correctamente", variant: "success" },
  error: { text: "Error de validación", variant: "error" },
  failed: { text: "Error de envío", variant: "error" },
} as const;

function cardState(items: SelectedFile[]): keyof typeof states {
  if (items.some((item) => item.status === "error")) return "error";
  if (items.some((item) => item.status === "failed")) return "failed";
  if (items.some((item) => item.status === "uploading")) return "uploading";
  if (items.length && items.every((item) => item.status === "sent")) return "sent";
  return items.length ? "selected" : "empty";
}

/** Upload tile of one support type: select or drop PDFs, per-file status and removal before sending. */
export function SupportUploadCard({ code, label, multiple, items, disabled, onAdd, onRemove }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const state = states[cardState(items)];
  const inputId = `support-${code}`;
  const locked = disabled || items.some((item) => item.status === "uploading");

  function pick(files: FileList | null) {
    if (locked || !files?.length) return;
    onAdd(code, multiple ? Array.from(files) : [files[0]]);
    if (input.current) input.current.value = "";
  }

  return (
    <section aria-label={`${code} – ${label}`} className={cn("flex min-h-64 flex-col gap-3 rounded-xl border bg-white p-4 dark:bg-white/3",
      state.variant === "error" ? "border-red-300 dark:border-red-500/40" : state.variant === "success" ? "border-green-300 dark:border-green-500/40" : "border-gray-200 dark:border-gray-800")}>
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-gray-800 dark:text-white/90">{code}</h3>
          <p className="text-xs text-gray-500 dark:text-gray-400">{label}</p>
        </div>
        <Badge variant={state.variant}>{state.text}</Badge>
      </header>
      <div
        onDragOver={(event) => { event.preventDefault(); if (!locked) setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => { event.preventDefault(); setDragging(false); pick(event.dataTransfer.files); }}
        className={cn("flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed px-3 py-4 text-center transition-colors",
          dragging ? "border-brand-500 bg-brand-50 dark:bg-brand-500/10" : "border-gray-300 dark:border-gray-700",
          locked && "opacity-60")}>
        <Upload aria-hidden="true" className="size-5 text-gray-400" />
        <input ref={input} id={inputId} type="file" accept="application/pdf,.pdf" multiple={multiple} disabled={locked} className="sr-only"
          aria-label={`Seleccionar PDF para ${code}`} onChange={(event) => pick(event.target.files)} />
        <Button type="button" variant="outline" size="xs" disabled={locked} onClick={() => input.current?.click()}>
          {multiple ? "Agregar PDF" : items.length ? "Reemplazar PDF" : "Seleccionar PDF"}
        </Button>
        <p className="text-xs text-gray-500 dark:text-gray-400">o arrastre {multiple ? "los archivos" : "el archivo"} aquí</p>
      </div>
      <ul className="flex flex-col gap-2">
        {items.map((item) => (
          <li key={item.id} className="flex items-center gap-2 rounded-lg bg-gray-50 px-2.5 py-2 dark:bg-white/5">
            <FileText aria-hidden="true" className="size-4 shrink-0 text-red-500" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium text-gray-800 dark:text-white/90" title={item.file.name}>{item.file.name}</p>
              <p className={cn("text-xs", item.error ? "text-red-600 dark:text-red-400" : "text-gray-500 dark:text-gray-400")}>
                {item.error ?? formatSize(item.file.size)}
              </p>
            </div>
            {item.status === "uploading" && <Spinner />}
            {item.status !== "uploading" && item.status !== "sent" && (
              <Button type="button" variant="ghost" size="icon-xs" aria-label={`Retirar ${item.file.name}`} onClick={() => onRemove(item.id)}>
                <X aria-hidden="true" className="size-4" />
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
