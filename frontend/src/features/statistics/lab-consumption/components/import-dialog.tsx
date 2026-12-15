import { useState } from "react";
import { FileImportDialog, useFileImport, type FileImportItem, type FileImportSlot } from "@/components/shared/file-import";
import { useNotifyError } from "@/components/shared/toast/use-error-toast";
import { DocumentTextIcon, LayoutGridIcon } from "@/icons";
import { ApiError } from "@/lib/http/api-error";
import { labConsumptionApi } from "../api/lab-consumption-api";
import type { AnnarLabReport, SerLaboralReport } from "../types";

const slots: FileImportSlot[] = [
  { id: "ser", title: "CSV de Ser Laboral", accept: [".csv"], hint: "Formato aceptado: CSV (.csv)", icon: <DocumentTextIcon />, inputLabel: "CSV Ser Laboral" },
  { id: "annar", title: "Excel de ANNAR LAB", accept: [".xls", ".xlsx"], hint: "Formatos aceptados: Excel (.xls) y (.xlsx)", icon: <LayoutGridIcon />, inputLabel: "Excel ANNAR LAB" },
];
const tabs = { ser: "ser-laboral", annar: "annar-lab" } as const;

/** Each selected file owns its outcome. Successful files aren't resubmitted on partial retries. */
export function ImportDialog({ onClose, controller, onPending, onSerLaboral, onAnnarLab, onSuccess }: {
  onClose: () => void; controller: AbortController; onPending: (pending: boolean) => void;
  onSerLaboral: (result: SerLaboralReport) => void; onAnnarLab: (result: AnnarLabReport) => void; onSuccess: (tab: string) => void;
}) {
  const files = useFileImport({ slots });
  const notifyError = useNotifyError();
  const [pending, setPending] = useState(false);

  async function process(item: FileImportItem): Promise<boolean> {
    const { signal } = controller;
    try {
      if (item.slotId === "ser") {
        const result = await labConsumptionApi.uploadSerLaboral(item.file, signal);
        if (!signal.aborted) { onSerLaboral(result); files.patch(item.id, { status: "success", message: `Ser Laboral: ${result.total} registros importados.${result.omitidas !== undefined ? ` Omitidas: ${result.omitidas}.` : ""}`, detail: result.advertencias }); }
      } else {
        const result = await labConsumptionApi.uploadAnnarLab(item.file, signal);
        if (!signal.aborted) { onAnnarLab(result); files.patch(item.id, { status: "success", message: `ANNAR LAB: ${result.total} registros importados.`, detail: result.advertencias }); }
      }
      return true;
    } catch (error) {
      if (!signal.aborted) {
        const message = error instanceof ApiError ? error.message : "No se pudo importar el archivo. Intenta de nuevo.";
        files.patch(item.id, { status: "failed", message });
        notifyError(message);
      }
      return false;
    }
  }

  async function run(targets: FileImportItem[]) {
    if (pending || targets.length === 0 || controller.signal.aborted) return;
    setPending(true); onPending(true);
    for (const target of targets) files.patch(target.id, { status: "uploading", message: undefined });
    const results = await Promise.all(targets.map(async (target) => ({ ok: await process(target), tab: tabs[target.slotId as keyof typeof tabs] })));
    if (controller.signal.aborted) return;
    setPending(false); onPending(false);
    if (results.every((result) => result.ok)) onSuccess(results[0].tab);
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
