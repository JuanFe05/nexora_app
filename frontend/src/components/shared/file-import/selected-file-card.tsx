import { useRef } from "react";
import { ArrowLeftRight, CircleAlert, CircleCheck, File as FileIcon, FileChartColumn, FileImage, FileSpreadsheet, FileText, RotateCw, Trash2, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/utils";
import type { FileImportStatus } from "./types";
import { fileFormat, formatFileSize } from "./validation";

type FileKind = "excel" | "csv" | "pdf" | "word" | "text" | "image" | "file";
const kinds: Record<string, FileKind> = { xls: "excel", xlsx: "excel", xlsm: "excel", csv: "csv", pdf: "pdf", doc: "word", docx: "word", txt: "text", png: "image", jpg: "image", jpeg: "image" };
/** Same compact container for every format; only the Lucide icon and its discreet accent change. */
const kindVisual: Record<FileKind, { Icon: LucideIcon; tone: string }> = {
  excel: { Icon: FileSpreadsheet, tone: "bg-green-50 text-green-600 ring-green-100 dark:bg-green-500/10 dark:text-green-400 dark:ring-green-500/20" },
  csv: { Icon: FileChartColumn, tone: "bg-blue-50 text-blue-600 ring-blue-100 dark:bg-blue-500/10 dark:text-blue-400 dark:ring-blue-500/20" },
  pdf: { Icon: FileText, tone: "bg-red-50 text-red-600 ring-red-100 dark:bg-red-500/10 dark:text-red-400 dark:ring-red-500/20" },
  word: { Icon: FileText, tone: "bg-brand-50 text-brand-500 ring-brand-100 dark:bg-brand-500/10 dark:text-brand-400 dark:ring-brand-500/20" },
  text: { Icon: FileText, tone: "bg-gray-100 text-gray-600 ring-gray-200 dark:bg-white/5 dark:text-gray-400 dark:ring-white/10" },
  image: { Icon: FileImage, tone: "bg-amber-50 text-amber-600 ring-amber-100 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-500/20" },
  file: { Icon: FileIcon, tone: "bg-gray-100 text-gray-500 ring-gray-200 dark:bg-white/5 dark:text-gray-400 dark:ring-white/10" },
};
const indicators = {
  validating: { text: "Validando", variant: "info" },
  selected: { text: "Archivo seleccionado", variant: "success" },
  uploading: { text: "Cargando", variant: "brand" },
  success: { text: "Cargado correctamente", variant: "success" },
  invalid: { text: "Error de validación", variant: "error" },
  failed: { text: "Error de procesamiento", variant: "error" },
} as const;

/** Both actions share size, radius, typography, icon size and transition; only the Button variant (colour) differs. */
const actionSize = "w-full sm:w-36";

export type SelectedFileCardProps = {
  /** Compact support result presentation; leaves import and correction defaults intact. */
  supportResult?: boolean;
  name: string;
  /** Extension without the dot, for example `xlsx`. */
  extension: string;
  /** Size in bytes. */
  size?: number;
  /** Read-only metadata for an existing stored file; omits unknown size and processing summary. */
  storedMetadata?: string;
  /** Optional module-specific indicator; defaults to the generic import state. */
  statusLabel?: string;
  /** Allows replacing a stored file without offering removal. */
  replacementOnly?: boolean;
  /** Document type description; defaults to the known format of the extension. */
  description?: string;
  status: FileImportStatus | "validating";
  /** Specific validation / processing error, or the success summary. */
  message?: string;
  detail?: readonly string[];
  /** 0-100; omit for an indeterminate bar while `status` is `uploading`. */
  progress?: number;
  /** Extensions (with dot) the replacement picker accepts. */
  accept?: readonly string[];
  /** Hides «Reemplazar» when omitted. Receives the newly picked file; validation belongs to the owner. */
  onReplace?: (file: File) => void;
  onRemove: () => void;
  /** Hides «Reintentar» when omitted. */
  onRetry?: () => void;
  replaceLabel?: string;
  removeLabel?: string;
  retryLabel?: string;
  /** The whole import is busy or disabled. */
  locked?: boolean;
  /** Actions wrap into rows and share the card width instead of fixed-width buttons. */
  fluidActions?: boolean;
};

/**
 * Global card of a picked file: format icon, name, extension, size and type, a state indicator and
 * the replace / remove actions. It knows nothing about the module that owns the file.
 */
export function SelectedFileCard({
  supportResult = false, name, extension, size, storedMetadata, statusLabel, replacementOnly = false, description, status, message, detail, progress, accept, onReplace, onRemove, onRetry,
  replaceLabel = `Reemplazar ${name}`, removeLabel = `Quitar ${name}`, retryLabel = `Reintentar ${name}`, locked = false, fluidActions = false,
}: SelectedFileCardProps) {
  const input = useRef<HTMLInputElement>(null);
  const busy = status === "uploading" || status === "validating";
  const failed = status === "invalid" || status === "failed";
  const kind = kinds[extension.toLowerCase()] ?? "file";
  const { Icon, tone } = kindVisual[kind];
  const indicator = indicators[status];
  const editable = status !== "success" || replacementOnly;
  const disabled = locked || busy;
  const result = supportResult && (failed || status === "success");
  const resultActionSize = fluidActions ? "min-w-[7.5rem] flex-1 whitespace-nowrap" : result ? "shrink-0 whitespace-nowrap" : actionSize;

  return (
    <li className={cn("flex min-w-0 flex-col items-center gap-3.5 rounded-xl border bg-white p-4 text-center shadow-theme-xs sm:p-5 dark:bg-white/3", failed ? "border-red-300 dark:border-red-500/40" : "border-gray-200 dark:border-gray-800", result && "box-border items-start overflow-hidden text-left", result && status === "success" && "border-green-200 dark:border-green-500/30")} >
      <span aria-hidden="true" data-file-kind={kind} className={cn("flex size-11 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset", tone)}><Icon className="size-5" strokeWidth={1.75} /></span>
      <div className={cn("flex w-full min-w-0 flex-col items-center gap-1.5", result && "items-start overflow-hidden box-border")}>
        <p className={cn("max-w-full text-sm font-semibold leading-5 text-gray-800 dark:text-white/90", result ? "truncate" : "break-all")} title={name}>{name}</p>
        <p className={cn("flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs text-gray-500 dark:text-gray-400", result && "justify-start")}>
          <Badge variant="neutral" className="uppercase">{extension || "—"}</Badge>
          {size !== undefined && <><span className="font-medium text-gray-700 dark:text-gray-300">{formatFileSize(size)}</span>
          <span aria-hidden="true">·</span></>}
          <span>{description ?? fileFormat(name)}</span>
        </p>
      </div>
      {!result && <Badge variant={indicator.variant} className="gap-1.5">
        {busy ? <Spinner aria-label="Procesando" className="size-3.5 motion-reduce:animate-none" /> : failed ? <CircleAlert aria-hidden="true" className="size-3.5" /> : <CircleCheck aria-hidden="true" className="size-3.5" />}
        {statusLabel ?? indicator.text}
      </Badge>}
      {status === "uploading" && (
        <div className="flex w-full flex-col gap-1.5">
          <p role="status" className="text-xs text-brand-600 dark:text-brand-400">Subiendo y procesando archivo…{progress !== undefined && ` ${Math.round(progress)} %`}</p>
          <div role="progressbar" aria-label={`Progreso de ${name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress === undefined ? undefined : Math.round(progress)} className="h-1.5 overflow-hidden rounded-full bg-gray-200 dark:bg-gray-800">
            <div className={cn("h-full rounded-full bg-brand-500 transition-all", progress === undefined && "w-full animate-pulse motion-reduce:animate-none")} style={progress === undefined ? undefined : { width: `${Math.min(100, Math.max(0, progress))}%` }} />
          </div>
        </div>
      )}
      {storedMetadata !== undefined && <p className="max-w-full whitespace-pre-wrap break-words text-xs text-gray-500 dark:text-gray-400">{storedMetadata}</p>}
      {status === "success" && storedMetadata === undefined && (
        <div role="status" className="max-w-full text-xs text-green-700 dark:text-green-400">
          <p className="font-medium">{result ? "Documento almacenado correctamente" : message ?? statusLabel ?? "Cargado correctamente."}</p>
          {!result && detail && detail.length > 0 && <ul className="mt-1 list-disc space-y-0.5 pl-4 text-left">{detail.map((line, index) => <li key={`${index}-${line}`}>{line}</li>)}</ul>}
        </div>
      )}
      {failed && result && <p role="alert" className="w-full min-w-0 box-border break-words rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-400">{message?.trim() || "No se pudo completar el procesamiento del archivo. Puedes intentar nuevamente o seleccionar otro documento."}</p>}
      {failed && !result && (
        <p role="alert" className="flex max-w-full items-start justify-center gap-2 text-xs text-red-600 dark:text-red-400">
          <CircleAlert aria-hidden="true" className="mt-px size-4 shrink-0" />
          <span><span className="font-medium">{status === "invalid" ? "Error de validación: " : "Error de procesamiento: "}</span>{message}</span>
        </p>
      )}
      {editable && (
        <div className={fluidActions ? "flex w-full min-w-0 flex-wrap items-center justify-center gap-2" : result ? "flex flex-wrap items-center gap-2 min-w-0" : "flex w-full flex-col items-center gap-2 sm:w-auto sm:flex-row sm:justify-center"}>
          {status === "failed" && onRetry && <Button type="button" size="sm" className={resultActionSize} disabled={disabled} aria-label={retryLabel} onClick={onRetry}><RotateCw aria-hidden="true" />Reintentar</Button>}
          {onReplace && (
            <>
              <input ref={input} type="file" accept={accept?.join(",")} aria-label={`Archivo de reemplazo para ${name}`} disabled={disabled} tabIndex={-1} className="sr-only" onChange={(event) => {
                const picked = event.target.files?.[0];
                event.target.value = "";
                if (picked) onReplace(picked);
              }} />
              <Button type="button" variant={result ? "ghost" : "outline"} size="sm" className={resultActionSize} disabled={disabled} aria-label={replaceLabel} onClick={() => input.current?.click()}><ArrowLeftRight aria-hidden="true" />Reemplazar</Button>
            </>
          )}
          {!replacementOnly && <Button type="button" variant={result ? "ghost" : "destructive"} size="sm" className={cn(resultActionSize, result && "text-red-600 hover:bg-red-50 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-500/10")} disabled={disabled} title={result ? removeLabel : undefined} aria-label={removeLabel} onClick={onRemove}><Trash2 aria-hidden="true" />Quitar</Button>}
        </div>
      )}
    </li>
  );
}
