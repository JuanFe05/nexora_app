import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FileContentValidator, FileImportItem, FileImportSlot } from "./types";
import { fileKey, isPending, validateFileBasics } from "./validation";

type Checked = { file: File; id: string; error: string | null };

/**
 * Selection state of the shared import component. It validates and keeps files; it never
 * uploads. The owning module processes `pending` items and reports back through `patch`.
 * Selection is synchronous unless a `validateContent` function is supplied.
 */
export function useFileImport({ slots, validateContent, showValidating = false }: {
  slots: readonly FileImportSlot[]; validateContent?: FileContentValidator;
  /** List files as `validating` while `validateContent` runs, instead of adding them afterwards. */
  showValidating?: boolean;
}) {
  const [items, setItems] = useState<FileImportItem[]>([]);
  const counter = useRef(0);
  const slotsRef = useRef(slots);
  const validatorRef = useRef(validateContent);
  const itemsRef = useRef<FileImportItem[]>([]);
  useEffect(() => { slotsRef.current = slots; validatorRef.current = validateContent; itemsRef.current = items; });

  const add = useCallback((slotId: string, files: File[]): Promise<void> => {
    const slot = slotsRef.current.find((entry) => entry.id === slotId);
    if (!slot || files.length === 0) return Promise.resolve();
    const single = (slot.maxFiles ?? 1) <= 1;
    const prepared: Checked[] = (single ? files.slice(0, 1) : files).map((file) => ({ file, id: `${slotId}-${++counter.current}`, error: validateFileBasics(file, slot) }));

    function commit(checked: Checked[], validating = false) {
      setItems((current) => {
        const kept = current.filter((item) => !(single && item.slotId === slotId && item.status !== "uploading"));
        const known = new Set(kept.map((item) => fileKey(item.file)));
        let inSlot = kept.filter((item) => item.slotId === slotId && item.status !== "invalid").length;
        const added: FileImportItem[] = checked.map(({ file, id, error }) => {
          const key = fileKey(file);
          let message = error;
          if (!message && known.has(key)) message = "Este archivo ya está seleccionado.";
          if (!message && !single && inSlot >= (slot!.maxFiles ?? 1)) message = `Se permite un máximo de ${slot!.maxFiles} archivos.`;
          known.add(key);
          if (!message) inSlot += 1;
          return { id, slotId, file, status: message ? "invalid" : "selected", message: message ?? undefined, ...(validating && !message && { validating }) };
        });
        return [...kept, ...added];
      });
    }

    const validator = validatorRef.current;
    if (!validator) {
      commit(prepared);
      return Promise.resolve();
    }
    if (showValidating) {
      commit(prepared, true);
      return Promise.all(prepared.filter((entry) => !entry.error).map(async (entry) => {
        let error: string | null;
        try { error = (await validator(entry.file, slot)) ?? null; } catch { error = "No se pudo leer el archivo."; }
        // Matching by id and flag drops results for files removed or replaced meanwhile.
        setItems((current) => current.map((item) => (item.id === entry.id && item.validating ? { ...item, validating: false, status: error ? "invalid" : "selected", message: error ?? undefined } : item)));
      })).then(() => undefined);
    }
    return Promise.all(prepared.map(async (entry) => ({ ...entry, error: entry.error ?? (await validator(entry.file, slot)) ?? null }))).then((checked) => commit(checked));
  }, [showValidating]);

  /** Replaces one item in place with a newly picked file, applying the same validation as a new selection. */
  const replace = useCallback((id: string, file: File): Promise<void> => {
    const target = itemsRef.current.find((item) => item.id === id);
    const slot = target && slotsRef.current.find((entry) => entry.id === target.slotId);
    if (!target || !slot || target.status === "uploading") return Promise.resolve();
    const basic = validateFileBasics(file, slot);
    const commit = (error: string | null) => setItems((current) => current.map((item) => {
      if (item.id !== id) return item;
      const message = error ?? (current.some((other) => other.id !== id && fileKey(other.file) === fileKey(file)) ? "Este archivo ya está seleccionado." : null);
      return { id, slotId: item.slotId, file, status: message ? "invalid" : "selected", message: message ?? undefined };
    }));
    const validator = validatorRef.current;
    if (basic || !validator) {
      commit(basic);
      return Promise.resolve();
    }
    return Promise.resolve(validator(file, slot)).then((error) => commit(error ?? null));
  }, []);

  const remove = useCallback((id: string) => setItems((current) => current.filter((item) => item.id !== id)), []);
  const patch = useCallback((id: string, change: Partial<FileImportItem>) => setItems((current) => current.map((item) => (item.id === id ? { ...item, ...change } : item))), []);
  const clear = useCallback(() => setItems([]), []);

  return useMemo(() => ({
    items,
    add,
    replace,
    remove,
    patch,
    clear,
    /** Valid items waiting to be processed (selected or failed). */
    pending: items.filter(isPending),
    hasInvalid: items.some((item) => item.status === "invalid"),
  }), [items, add, replace, remove, patch, clear]);
}
