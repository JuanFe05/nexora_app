import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FileContentValidator, FileImportItem, FileImportSlot } from "./types";
import { fileKey, isPending, validateFileBasics } from "./validation";

/**
 * Selection state of the shared import component. It validates and keeps files; it never
 * uploads. The owning module processes `pending` items and reports back through `patch`.
 */
export function useFileImport({ slots, validateContent }: { slots: readonly FileImportSlot[]; validateContent?: FileContentValidator }) {
  const [items, setItems] = useState<FileImportItem[]>([]);
  const counter = useRef(0);
  const slotsRef = useRef(slots);
  const validatorRef = useRef(validateContent);
  useEffect(() => { slotsRef.current = slots; validatorRef.current = validateContent; });

  const add = useCallback(async (slotId: string, files: File[]) => {
    const slot = slotsRef.current.find((entry) => entry.id === slotId);
    if (!slot || files.length === 0) return;
    const single = (slot.maxFiles ?? 1) <= 1;
    const checked: { file: File; id: string; error: string | null }[] = [];
    for (const file of single ? files.slice(0, 1) : files) {
      const error = validateFileBasics(file, slot) ?? (await validatorRef.current?.(file, slot)) ?? null;
      checked.push({ file, id: `${slotId}-${++counter.current}`, error });
    }
    setItems((current) => {
      const kept = current.filter((item) => !(single && item.slotId === slotId && item.status !== "uploading"));
      const known = new Set(kept.map((item) => fileKey(item.file)));
      let inSlot = kept.filter((item) => item.slotId === slotId).length;
      const added: FileImportItem[] = checked.map(({ file, id, error }) => {
        const key = fileKey(file);
        let message = error;
        if (!message && known.has(key)) message = "Este archivo ya está seleccionado.";
        if (!message && !single && inSlot >= (slot.maxFiles ?? 1)) message = `Se permite un máximo de ${slot.maxFiles} archivos.`;
        known.add(key);
        if (!message) inSlot += 1;
        return { id, slotId, file, status: message ? "invalid" : "selected", message: message ?? undefined };
      });
      return [...kept, ...added];
    });
  }, []);

  const remove = useCallback((id: string) => setItems((current) => current.filter((item) => item.id !== id)), []);
  const patch = useCallback((id: string, change: Partial<FileImportItem>) => setItems((current) => current.map((item) => (item.id === id ? { ...item, ...change } : item))), []);
  const clear = useCallback(() => setItems([]), []);

  return useMemo(() => ({
    items,
    add,
    remove,
    patch,
    clear,
    /** Valid items waiting to be processed (selected or failed). */
    pending: items.filter(isPending),
    hasInvalid: items.some((item) => item.status === "invalid"),
  }), [items, add, remove, patch, clear]);
}
