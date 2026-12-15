import { useRef, useState } from "react";
import { CircleAlert, CircleCheck, Download, Eye, FileText, Replace, RotateCw, Upload, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/utils";
import type { FileImportItem, FileImportSlot } from "./types";
import { fileExtension, fileFormat, formatFileSize, slotHint } from "./validation";

export type FileImportCardProps = {
  slot: FileImportSlot;
  items: readonly FileImportItem[];
  /** The whole component is busy or disabled. */
  locked: boolean;
  onAdd: (slotId: string, files: File[]) => void;
  onRemove: (id: string) => void;
  onRetry?: (item: FileImportItem) => void;
  onPreview: (item: FileImportItem) => void;
  onDownload: (item: FileImportItem) => void;
};

const states = {
  empty: { text: "Sin archivo", variant: "neutral" },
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
  if (items.length && items.every((item) => item.status === "success")) return "success";
  return items.length ? "selected" : "empty";
}

function FileTile({ item, single, title, locked, input, onRemove, onRetry, onPreview, onDownload }: {
  item: FileImportItem; single: boolean; title: string; locked: boolean; input: React.RefObject<HTMLInputElement | null>;
  onRemove: FileImportCardProps["onRemove"]; onRetry?: FileImportCardProps["onRetry"]; onPreview: FileImportCardProps["onPreview"]; onDownload: FileImportCardProps["onDownload"];
}) {
  const { file, status } = item;
  const busy = status === "uploading";
  const hasFile = status !== "invalid";
  const name = file.name;
  return (
    <li className={cn("flex flex-col gap-3 rounded-xl border p-3", status === "invalid" || status === "failed" ? "border-error-300 bg-error-50/40 dark:border-error-500/40 dark:bg-error-500/5" : status === "success" ? "border-success-300 bg-success-50/40 dark:border-success-500/40 dark:bg-success-500/5" : "border-gray-200 bg-gray-50/60 dark:border-gray-800 dark:bg-white/3")}>
      <div className="flex min-w-0 items-start gap-3">
        <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-white text-brand-500 ring-1 ring-gray-200 dark:bg-gray-900 dark:text-brand-400 dark:ring-gray-700"><FileText className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-gray-800 dark:text-white/90" title={name}>{name}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
            <Badge variant="neutral" className="uppercase">{fileExtension(name) || "—"}</Badge>
            <span>{fileFormat(name)}</span>
            <span aria-hidden="true">·</span>
            <span>{formatFileSize(file.size)}</span>
          </p>
        </div>
        {status === "success" && <CircleCheck aria-hidden="true" className="size-5 shrink-0 text-success-600 dark:text-success-400" />}
      </div>
      {busy && (
        <div className="flex flex-col gap-1.5">
          <p role="status" className="flex items-center gap-2 text-xs text-brand-600 dark:text-brand-400"><Spinner aria-label="Procesando" className="size-4 motion-reduce:animate-none" />Subiendo y procesando archivo…{item.progress !== undefined && ` ${Math.round(item.progress)} %`}</p>
          <div role="progressbar" aria-label={`Progreso de ${name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={item.progress === undefined ? undefined : Math.round(item.progress)} className="h-1.5 overflow-hidden rounded-full bg-gray-200 dark:bg-gray-800">
            <div className={cn("h-full rounded-full bg-brand-500 transition-all", item.progress === undefined && "w-full animate-pulse motion-reduce:animate-none")} style={item.progress === undefined ? undefined : { width: `${Math.min(100, Math.max(0, item.progress))}%` }} />
          </div>
        </div>
      )}
      {status === "selected" && <p className="text-xs text-gray-500 dark:text-gray-400">Listo para importar.</p>}
      {status === "success" && (
        <div role="status" className="text-xs text-success-700 dark:text-success-400">
          <p className="font-medium">{item.message ?? "Cargado correctamente."}</p>
          {item.detail && item.detail.length > 0 && <ul className="mt-1 list-disc space-y-0.5 pl-4">{item.detail.map((line, index) => <li key={`${index}-${line}`}>{line}</li>)}</ul>}
        </div>
      )}
      {(status === "invalid" || status === "failed") && (
        <p role="alert" className="flex items-start gap-2 text-xs text-error-600 dark:text-error-400">
          <CircleAlert aria-hidden="true" className="mt-px size-4 shrink-0" />
          <span><span className="font-medium">{status === "invalid" ? "Error de validación: " : "Error de procesamiento: "}</span>{item.message}</span>
        </p>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        {hasFile && <Button type="button" variant="outline" size="xs" disabled={busy} aria-label={`Previsualizar ${name}`} onClick={() => onPreview(item)}><Eye aria-hidden="true" />Previsualizar</Button>}
        {hasFile && <Button type="button" variant="outline" size="xs" disabled={busy} aria-label={`Descargar ${name}`} onClick={() => onDownload(item)}><Download aria-hidden="true" />Descargar</Button>}
        {status === "failed" && onRetry && <Button type="button" size="xs" disabled={locked || busy} aria-label={`Reintentar ${name}`} onClick={() => onRetry(item)}><RotateCw aria-hidden="true" />Reintentar</Button>}
        {single && status !== "success" && <Button type="button" variant="ghost" size="xs" disabled={locked || busy} aria-label={`Reemplazar archivo de ${title}`} onClick={() => input.current?.click()}><Replace aria-hidden="true" />Reemplazar</Button>}
        {status !== "success" && <Button type="button" variant="ghost" size="xs" disabled={busy || locked} aria-label={`Quitar ${name}`} onClick={() => onRemove(item.id)}><X aria-hidden="true" />Quitar</Button>}
      </div>
    </li>
  );
}

/** One upload area: dashed drop zone while empty, informative file tiles once files are selected. */
export function FileImportCard({ slot, items, locked, onAdd, onRemove, onRetry, onPreview, onDownload }: FileImportCardProps) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const maxFiles = slot.maxFiles ?? 1;
  const single = maxFiles <= 1;
  const state = states[cardState(items)];
  const disabled = locked || Boolean(slot.disabled);
  const full = items.filter((item) => item.status !== "invalid").length >= maxFiles;
  const showZone = single ? items.length === 0 : !full;
  const hintId = `file-import-${slot.id}-hint`;
  const accept = slot.accept.join(",");
  const inputLabel = slot.inputLabel ?? `Archivo de ${slot.title}`;
  const selectLabel = slot.selectLabel ?? `Seleccionar archivo para ${slot.title}`;

  function pick(files: FileList | File[] | null | undefined) {
    if (disabled || !files || files.length === 0) return;
    onAdd(slot.id, Array.from(files));
    if (input.current) input.current.value = "";
  }

  const invalid = state.variant === "error";
  return (
    <section aria-label={slot.ariaLabel ?? slot.title} data-state={cardState(items)} className={cn("flex min-w-0 flex-col gap-4 rounded-2xl border bg-white p-4 shadow-theme-xs sm:p-5 dark:bg-gray-900/40", invalid ? "border-error-300 dark:border-error-500/50" : state.variant === "success" ? "border-success-300 dark:border-success-500/40" : "border-gray-200 dark:border-gray-800")}>
      <header className="flex items-start gap-3">
        <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-500 dark:bg-brand-500/10 dark:text-brand-400 [&_svg]:size-5">{slot.icon ?? <FileText />}</span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-gray-800 dark:text-white/90">{slot.title}</h3>
          {slot.subtitle && <p className="text-xs text-gray-500 dark:text-gray-400">{slot.subtitle}</p>}
        </div>
        <Badge variant={state.variant} className="shrink-0">{state.text}</Badge>
      </header>
      <input ref={input} type="file" accept={accept} multiple={!single} aria-label={inputLabel} aria-describedby={hintId} disabled={disabled} tabIndex={-1} className="sr-only" onChange={(event) => pick(event.target.files)} />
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
          <p id={hintId} className="text-xs text-gray-500 dark:text-gray-400">{slotHint(slot)}</p>
        </div>
      )}
      {!showZone && <p id={hintId} className="sr-only">{slotHint(slot)}</p>}
      {items.length > 0 && (
        <ul className="flex flex-col gap-2.5">
          {items.map((item) => <FileTile key={item.id} item={item} single={single} title={slot.title} locked={locked} input={input} onRemove={onRemove} onRetry={onRetry} onPreview={onPreview} onDownload={onDownload} />)}
        </ul>
      )}
    </section>
  );
}
