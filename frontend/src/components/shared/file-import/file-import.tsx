import type { ElementType, ReactNode } from "react";
import { FileUp, LoaderCircle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/utils";
import { FileImportAddCard, type FileImportAddCardProps } from "./add-card";
import { FileImportCard } from "./file-import-card";
import type { FileImportItem, FileImportSlot } from "./types";
import { isPending } from "./validation";

export type FileImportProps = {
  /** Stored files are display-only and never enter the upload queue. */
  existing?: Readonly<Record<string, { name: string; detail?: string }>>;
  correctionLabels?: boolean;
  title?: string;
  description?: string;
  /** The host container already shows the title and description. */
  hideHeader?: boolean;
  icon?: ReactNode;
  /** Module context and associated record, for example `[{ label: "Admisión", value: "79307" }]`. */
  context?: readonly { label: string; value: ReactNode }[];
  slots: readonly FileImportSlot[];
  items: readonly FileImportItem[];
  onAdd: (slotId: string, files: File[]) => void;
  onRemove: (id: string) => void;
  /** Removes a whole card flagged `removable` (distinct from `onRemove`, which only drops one file). */
  onRemoveSlot?: (slotId: string) => void;
  /** Replaces one file of a multi-file slot with a newly picked one (validated like any selection). */
  onReplace?: (id: string, file: File) => void;
  /** Processes only that failed item again. Omit to hide «Reintentar». */
  onRetry?: (item: FileImportItem) => void;
  /** Starts processing; the owner handles only the pending (selected or failed) items. */
  onSubmit: () => void;
  onCancel?: () => void;
  onClose?: () => void;
  pending?: boolean;
  disabled?: boolean;
  /** Shown above the cards (eligibility notices, instructions). */
  notice?: ReactNode;
  footerNote?: ReactNode;
  /** Hides the "missing required documents" hint (the submit rule is unchanged). */
  hideMissingHint?: boolean;
  /** «Add another» tile rendered as one more cell of the card grid, after the last card. Omit to hide it. */
  addCard?: FileImportAddCardProps;
  /** Rendered right after the cards (for example an «add another» action). */
  afterCards?: ReactNode;
  submitLabel?: string;
  pendingLabel?: string;
  cancelLabel?: string;
  /** Desktop columns; defaults to 2 (1 for a single slot). */
  columns?: 1 | 2 | 3 | 4;
  /** Lets a dialog wrapper provide accessible title and description elements. */
  headingComponents?: { Title: ElementType; Description: ElementType };
  className?: string;
};

const columnClasses = { 1: "", 2: "md:grid-cols-2", 3: "md:grid-cols-2 xl:grid-cols-3", 4: "sm:grid-cols-2 xl:grid-cols-4" } as const;

/** Global file import panel: cards per document field, per-file states and one pair of actions. */
export function FileImport({
  existing, correctionLabels, hideHeader = false,
  title = "Importar archivos", description = "Selecciona los archivos que deseas importar. Cada archivo se procesa por separado.", icon, context, slots, items,
  onAdd, onRemove, onRemoveSlot, onRetry, onReplace, onSubmit, onCancel, onClose, pending = false, disabled = false, notice, footerNote, hideMissingHint = false, addCard, afterCards,
  submitLabel = "Importar archivos", pendingLabel = "Importando…", cancelLabel = "Cancelar", columns, headingComponents, className,
}: FileImportProps) {
  const { Title, Description } = headingComponents ?? { Title: "h2", Description: "p" };
  const locked = disabled || pending;
  const invalid = items.filter((item) => item.status === "invalid").length;
  const ready = items.filter(isPending).length;
  const done = items.filter((item) => item.status === "success").length;
  const missing = slots.filter((slot) => slot.required && !slot.satisfied && !items.some((item) => item.slotId === slot.id && (item.status === "selected" || item.status === "uploading" || item.status === "success" || item.status === "failed")));
  const validating = items.some((item) => item.validating);
  const canSubmit = !locked && !validating && ready > 0 && invalid === 0 && missing.length === 0;
  const cols = columns ?? (slots.length === 1 ? 1 : 2);
  const summary = [ready > 0 && `${ready} listo${ready === 1 ? "" : "s"} para importar`, done > 0 && `${done} cargado${done === 1 ? "" : "s"}`, invalid > 0 && `${invalid} con error de validación`].filter(Boolean).join(" · ");

  return (
    <form aria-busy={pending} onSubmit={(event) => { event.preventDefault(); if (canSubmit) onSubmit(); }} className={cn("flex min-h-0 min-w-0 flex-col gap-5", className)}>
      {!hideHeader && <header className="flex items-start gap-3">
        <span aria-hidden="true" className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-500 dark:bg-brand-500/10 dark:text-brand-400 [&_svg]:size-6">{icon ?? <FileUp />}</span>
        <div className="min-w-0 flex-1">
          <Title className="text-lg font-semibold text-gray-800 dark:text-white/90">{title}</Title>
          <Description className="mt-0.5 text-sm text-gray-500 dark:text-gray-400">{description}</Description>
        </div>
        {onClose && <Button type="button" variant="ghost" size="icon-sm" className="-mt-1 -me-1 rounded-full text-gray-400 hover:text-gray-700 dark:text-gray-400 dark:hover:text-white" disabled={pending} aria-label="Cerrar" onClick={onClose}><X aria-hidden="true" /></Button>}
      </header>}
      {context && context.length > 0 && (
        <dl aria-label="Contexto de la carga" className="flex flex-wrap gap-x-6 gap-y-1 rounded-xl bg-gray-50 px-4 py-3 text-sm dark:bg-white/5">
          {context.map((entry) => <div key={entry.label} className="flex min-w-0 gap-1.5"><dt className="text-gray-500 dark:text-gray-400">{entry.label}:</dt><dd className="min-w-0 break-words font-medium text-gray-800 dark:text-white/90">{entry.value}</dd></div>)}
        </dl>
      )}
      {notice}
      <div className={cn("grid items-stretch gap-4", columnClasses[cols])}>
        {slots.map((slot) => (
          <FileImportCard existing={existing?.[slot.id]} correctionLabels={correctionLabels} key={slot.id} slot={slot} items={items.filter((item) => item.slotId === slot.id)} locked={locked} onAdd={onAdd} onRemove={onRemove} onRetry={onRetry} onReplace={onReplace} onRemoveSlot={onRemoveSlot} />
        ))}
        {addCard && <FileImportAddCard {...addCard} disabled={addCard.disabled || locked} />}
      </div>
      {afterCards && <div className="flex">{afterCards}</div>}
      {footerNote && <div className="text-xs leading-5 text-gray-500 dark:text-gray-400">{footerNote}</div>}
      <footer className="flex flex-col gap-3 border-t border-gray-200 pt-4 sm:flex-row sm:items-center sm:justify-between dark:border-gray-800">
        <p role="status" className={cn("text-xs", invalid > 0 ? "text-red-600 dark:text-red-400" : "text-gray-500 dark:text-gray-400")}>
          {invalid > 0 ? "Corrija o quite los archivos con error para poder importar." : missing.length > 0 && !hideMissingHint ? `Falta adjuntar los documentos obligatorios: ${missing.map((slot) => slot.title).join(", ")}.` : summary || "Aún no hay archivos válidos para importar."}
        </p>
        <div className="flex flex-col-reverse gap-3 sm:flex-row">
          {onCancel && <Button type="button" variant="outline" size="lg" disabled={pending} onClick={onCancel}>{cancelLabel}</Button>}
          <Button type="submit" size="lg" disabled={!canSubmit}>{pending && <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" />}{pending ? pendingLabel : submitLabel}</Button>
        </div>
      </footer>
    </form>
  );
}

/** Modal presentation of the same component. Closing is blocked while processing. */
export function FileImportDialog({ open = true, onOpenChange, onClose, pending, ...props }: FileImportProps & { open?: boolean; onOpenChange?: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !pending) { onOpenChange?.(false); onClose?.(); } }}>
      <DialogContent showCloseButton={false} className="gap-0 sm:max-w-4xl">
        <FileImport {...props} pending={pending} onClose={onClose ?? (() => onOpenChange?.(false))} headingComponents={{ Title: DialogTitle, Description: DialogDescription }} />
      </DialogContent>
    </Dialog>
  );
}
