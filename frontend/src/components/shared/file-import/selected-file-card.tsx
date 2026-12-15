import { useRef } from "react";
import { ArrowLeftRight, CircleAlert, CircleCheck, File as FileIcon, FileImage, FileSpreadsheet, FileText, RotateCw, Trash2, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/utils";
import type { FileImportStatus } from "./types";
import { fileFormat, formatFileSize } from "./validation";

type FileKind = "spreadsheet" | "document" | "image" | "file";
const kinds: Record<string, FileKind> = { csv: "spreadsheet", xls: "spreadsheet", xlsx: "spreadsheet", xlsm: "spreadsheet", pdf: "document", doc: "document", docx: "document", txt: "document", png: "image", jpg: "image", jpeg: "image" };
const kindVisual: Record<FileKind, { Icon: LucideIcon; tone: string }> = {
  spreadsheet: { Icon: FileSpreadsheet, tone: "bg-success-50 text-success-600 dark:bg-success-500/10 dark:text-success-400" },
  document: { Icon: FileText, tone: "bg-error-50 text-error-600 dark:bg-error-500/10 dark:text-error-400" },
  image: { Icon: FileImage, tone: "bg-brand-50 text-brand-500 dark:bg-brand-500/10 dark:text-brand-400" },
  file: { Icon: FileIcon, tone: "bg-gray-100 text-gray-500 dark:bg-white/5 dark:text-gray-400" },
};
const indicators = {
  selected: { text: "Archivo seleccionado", variant: "success" },
  uploading: { text: "Cargando", variant: "brand" },
  success: { text: "Cargado correctamente", variant: "success" },
  invalid: { text: "Error de validación", variant: "error" },
  failed: { text: "Error de procesamiento", variant: "error" },
} as const;

/** Both actions share size, radius, typography, icon size and transition; only the colour tokens differ. */
const actionSize = "w-full sm:w-36";
const destructive = "border-error-200 bg-error-50 text-error-600 hover:border-error-300 hover:bg-error-100 hover:text-error-700 focus-visible:ring-error-500/20 dark:border-error-500/30 dark:bg-error-500/10 dark:text-error-400 dark:hover:bg-error-500/20 dark:hover:text-error-300";

export type SelectedFileCardProps = {
  name: string;
  /** Extension without the dot, for example `xlsx`. */
  extension: string;
  /** Size in bytes. */
  size: number;
  /** Document type description; defaults to the known format of the extension. */
  description?: string;
  status: FileImportStatus;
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
};

/**
 * Global card of a picked file: format icon, name, extension, size and type, a state indicator and
 * the replace / remove actions. It knows nothing about the module that owns the file.
 */
export function SelectedFileCard({
  name, extension, size, description, status, message, detail, progress, accept, onReplace, onRemove, onRetry,
  replaceLabel = `Reemplazar ${name}`, removeLabel = `Quitar ${name}`, retryLabel = `Reintentar ${name}`, locked = false,
}: SelectedFileCardProps) {
  const input = useRef<HTMLInputElement>(null);
  const busy = status === "uploading";
  const failed = status === "invalid" || status === "failed";
  const kind = kinds[extension.toLowerCase()] ?? "file";
  const { Icon, tone } = kindVisual[kind];
  const indicator = indicators[status];
  const editable = status !== "success";
  const disabled = locked || busy;

  return (
    <li className={cn("flex min-w-0 flex-col items-center gap-3.5 rounded-xl border bg-white p-4 text-center shadow-theme-xs sm:p-5 dark:bg-white/3", failed ? "border-error-300 dark:border-error-500/40" : "border-gray-200 dark:border-gray-800")}>
      <span aria-hidden="true" data-file-kind={kind} className={cn("flex size-12 shrink-0 items-center justify-center rounded-xl", tone)}><Icon className="size-6" /></span>
      <div className="flex w-full min-w-0 flex-col items-center gap-1.5">
        <p className="max-w-full break-all text-sm font-semibold leading-5 text-gray-800 dark:text-white/90" title={name}>{name}</p>
        <p className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
          <Badge variant="neutral" className="uppercase">{extension || "—"}</Badge>
          <span className="font-medium text-gray-700 dark:text-gray-300">{formatFileSize(size)}</span>
          <span aria-hidden="true">·</span>
          <span>{description ?? fileFormat(name)}</span>
        </p>
      </div>
      <Badge variant={indicator.variant} className="gap-1.5">
        {busy ? <Spinner aria-label="Procesando" className="size-3.5 motion-reduce:animate-none" /> : failed ? <CircleAlert aria-hidden="true" className="size-3.5" /> : <CircleCheck aria-hidden="true" className="size-3.5" />}
        {indicator.text}
      </Badge>
      {busy && (
        <div className="flex w-full flex-col gap-1.5">
          <p role="status" className="text-xs text-brand-600 dark:text-brand-400">Subiendo y procesando archivo…{progress !== undefined && ` ${Math.round(progress)} %`}</p>
          <div role="progressbar" aria-label={`Progreso de ${name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress === undefined ? undefined : Math.round(progress)} className="h-1.5 overflow-hidden rounded-full bg-gray-200 dark:bg-gray-800">
            <div className={cn("h-full rounded-full bg-brand-500 transition-all", progress === undefined && "w-full animate-pulse motion-reduce:animate-none")} style={progress === undefined ? undefined : { width: `${Math.min(100, Math.max(0, progress))}%` }} />
          </div>
        </div>
      )}
      {status === "success" && (
        <div role="status" className="max-w-full text-xs text-success-700 dark:text-success-400">
          <p className="font-medium">{message ?? "Cargado correctamente."}</p>
          {detail && detail.length > 0 && <ul className="mt-1 list-disc space-y-0.5 pl-4 text-left">{detail.map((line, index) => <li key={`${index}-${line}`}>{line}</li>)}</ul>}
        </div>
      )}
      {failed && (
        <p role="alert" className="flex max-w-full items-start justify-center gap-2 text-xs text-error-600 dark:text-error-400">
          <CircleAlert aria-hidden="true" className="mt-px size-4 shrink-0" />
          <span><span className="font-medium">{status === "invalid" ? "Error de validación: " : "Error de procesamiento: "}</span>{message}</span>
        </p>
      )}
      {editable && (
        <div className="flex w-full flex-col items-center gap-2 sm:w-auto sm:flex-row sm:justify-center">
          {status === "failed" && onRetry && <Button type="button" size="sm" className={actionSize} disabled={disabled} aria-label={retryLabel} onClick={onRetry}><RotateCw aria-hidden="true" />Reintentar</Button>}
          {onReplace && (
            <>
              <input ref={input} type="file" accept={accept?.join(",")} aria-label={`Archivo de reemplazo para ${name}`} disabled={disabled} tabIndex={-1} className="sr-only" onChange={(event) => {
                const picked = event.target.files?.[0];
                event.target.value = "";
                if (picked) onReplace(picked);
              }} />
              <Button type="button" variant="outline" size="sm" className={actionSize} disabled={disabled} aria-label={replaceLabel} onClick={() => input.current?.click()}><ArrowLeftRight aria-hidden="true" />Reemplazar</Button>
            </>
          )}
          <Button type="button" variant="outline" size="sm" className={cn(actionSize, destructive)} disabled={disabled} aria-label={removeLabel} onClick={onRemove}><Trash2 aria-hidden="true" />Quitar</Button>
        </div>
      )}
    </li>
  );
}
