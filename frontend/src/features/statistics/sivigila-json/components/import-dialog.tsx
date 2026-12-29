import { useState } from "react";
import { FileImportDialog, useFileImport, type FileImportItem, type FileImportSlot } from "@/components/shared/file-import";
import { useNotifyError } from "@/components/shared/toast/use-error-toast";
import { DocumentTextIcon } from "@/icons";
import { ApiError } from "@/lib/http/api-error";
import { sivigilaJsonApi } from "../api/sivigila-json-api";
import { REGIMES } from "../regimes";
import type { OriginalDocument, ProcessedFile, Regime } from "../types";
import { sha256Hex } from "../sha256";

const MAX_BYTES = 25 * 1024 * 1024;
const slots: FileImportSlot[] = REGIMES.map(({ id, title }) => ({
  id, title, accept: [".json"], maxBytes: MAX_BYTES, hint: "Formato aceptado: JSON (.json)", fluidActions: true, icon: <DocumentTextIcon />, inputLabel: `JSON ${title}`,
  statusLabels: { validating: "Validando", selected: "Listo para importar", uploading: "Importando", success: "Importado", invalid: "Error", failed: "Error" },
}));

/** Structural check only; the server repeats it and is the authority. */
async function validateContent(file: File): Promise<string | null> {
  let data: unknown;
  try {
    data = JSON.parse(await file.text());
  } catch {
    return "El archivo no contiene un JSON válido.";
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return "La estructura del archivo no es la esperada.";
  const document = data as Record<string, unknown>;
  for (const key of ["numDocumentoIdObligado", "numFactura"]) {
    const value = document[key];
    if (typeof value !== "string" || !value.trim()) return `Falta el campo «${key}» o está vacío.`;
  }
  const users = document.usuarios;
  if (!Array.isArray(users) || users.length === 0 || !users.every((user) => user && typeof user === "object" && !Array.isArray(user))) {
    return "El campo «usuarios» debe ser una lista de usuarios no vacía.";
  }
  return null;
}

/** Each file owns its outcome; imported files are never sent again. */
export function ImportDialog({ controller, onClose, onImported, duplicateOf }: {
  controller: AbortController; onClose: () => void;
  onImported: (regime: Regime, file: ProcessedFile, digest: string, original: OriginalDocument) => void;
  /** Title of the other regime already holding this content, or null. */
  duplicateOf: (regime: Regime, digest: string) => string | null;
}) {
  const files = useFileImport({ slots, validateContent, showValidating: true });
  const notifyError = useNotifyError();
  const [pending, setPending] = useState(false);

  async function process(item: FileImportItem): Promise<boolean> {
    const { signal } = controller;
    const regime = item.slotId as Regime;
    try {
      const digest = await sha256Hex(item.file);
      const other = duplicateOf(regime, digest);
      if (other) {
        files.patch(item.id, { status: "failed", message: `Este archivo ya fue importado en ${other}.` });
        return false;
      }
      const original = JSON.parse(await item.file.text()) as OriginalDocument;
      const result = await sivigilaJsonApi.procesar(regime, item.file, signal);
      if (!signal.aborted) {
        onImported(regime, result, digest, original);
        files.patch(item.id, { status: "success", message: `Factura ${result.num_factura}: ${result.total_usuarios} usuarios.` });
      }
      return true;
      } catch (error) {
        if (!signal.aborted) {
          const message = error instanceof ApiError ? error.message : `No se pudo importar el archivo: ${error instanceof Error ? error.message : String(error)}`;
          files.patch(item.id, { status: "failed", message });
          notifyError(message);
        }
        return false;
      }
  }

  async function run(targets: FileImportItem[]) {
    if (pending || targets.length === 0 || controller.signal.aborted) return;
    setPending(true);
    for (const target of targets) files.patch(target.id, { status: "uploading", message: undefined });
    const results = await Promise.all(targets.map(process));
    if (controller.signal.aborted) return;
    setPending(false);
    if (!results.every(Boolean)) return;
    // A file left in error in the other card keeps the modal open.
    if (files.items.every((item) => item.status !== "failed" || targets.some((target) => target.id === item.id))) onClose();
  }

  return (
    <FileImportDialog
      slots={slots} items={files.items} pending={pending} onAdd={(slotId, picked) => void files.add(slotId, picked)} onRemove={files.remove}
      description="Selecciona uno o ambos archivos. Cada archivo se procesa por separado."
      footerNote="Si un archivo falla, podrás reintentar sin volver a enviar el que ya se importó."
      onSubmit={() => void run(files.pending)} onRetry={(item) => void run([item])} onCancel={onClose} onClose={onClose}
    />
  );
}
