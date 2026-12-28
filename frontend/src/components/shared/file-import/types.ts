import type { ReactNode } from "react";

/**
 * Lifecycle of one picked file. The component only *selects* files; processing and
 * definitive storage belong to the module that owns the `onSubmit` / `onRetry` callbacks.
 *  - `selected`: valid, waiting to be processed
 *  - `uploading`: being processed (optional `progress` 0-100)
 *  - `success`: processed; never submitted again
 *  - `invalid`: local validation failed (blocks importing until fixed or removed)
 *  - `failed`: processing failed; can be retried individually
 */
export type FileImportStatus = "selected" | "uploading" | "success" | "invalid" | "failed";

export type FileImportItem = {
  id: string;
  slotId: string;
  file: File;
  status: FileImportStatus;
  /** Content check still running (only with `showValidating`); not submittable yet. */
  validating?: boolean;
  /** Specific validation / processing error, or a success summary line. */
  message?: string;
  /** 0-100. Omit for an indeterminate bar while `uploading`. */
  progress?: number;
  /** Backend reference returned by the owning module's upload API. */
  persistedId?: string;
  /** Extra result lines (for example processing warnings). */
  detail?: readonly string[];
};

/** One upload area: a document field or category (for example "HEV" or "CSV de Ser Laboral"). */
export type FileImportSlot = {
  id: string;
  title: string;
  /** Short secondary line under the title (for example the full document name). */
  subtitle?: string;
  /** Allowed extensions with the leading dot, lowercase: `[".pdf"]`. */
  accept: readonly string[];
  /** 1 (default) replaces the file; more than 1 allows several files up to this number. */
  maxFiles?: number;
  /** Maximum size per file in bytes. */
  maxBytes?: number;
  /** Overrides the automatic hint ("Formatos aceptados: PDF · Máximo 20 MB"). */
  hint?: string;
  /** Hides the per-card format/size hint (the owner states it once, for example in the panel description). */
  hideHint?: boolean;
  /** File actions wrap into rows that share the card width (no fixed-width buttons). */
  fluidActions?: boolean;
  /** Shows «Eliminar categoría» on the card; the owner decides what removing the whole card means. */
  removable?: boolean;
  icon?: ReactNode;
  /** Accessible name of the section (defaults to `title`). */
  ariaLabel?: string;
  /** Accessible name of the hidden file input (default: «Archivo de {title}»). */
  inputLabel?: string;
  /** Accessible name of the «Seleccionar archivo» button (default: «Seleccionar archivo para {title}»). */
  selectLabel?: string;
  disabled?: boolean;
  /** true = mandatory, false = optional (shows a label); omit for no requirement label. */
  required?: boolean;
  /** Module-specific indicator text per file state; omitted states keep the default. */
  statusLabels?: Partial<Record<FileImportStatus | "validating", string>>;
  /** A mandatory slot already fulfilled elsewhere (for example files stored in an earlier submission). */
  satisfied?: boolean;
};

/** Optional content check (for example a PDF signature). Return an error message or null. */
export type FileContentValidator = (file: File, slot: FileImportSlot) => Promise<string | null> | string | null;
