import { useEffect, useRef, useState } from "react";
import { useNotifyError } from "@/components/shared/toast/use-error-toast";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { DocumentTextIcon } from "@/icons";
import { ExportError } from "@/lib/table-export";

/**
 * Export options of Validación JSON: joined Excel export of the four tables and one JSON download for both regimes.
 * A plain row container (not Card, whose base is flex-col) so both controls always sit side by side, right-aligned.
 */
export function ExportPanel({ canExport, canDownloadJson, onExportUnified, onDownloadJson }: {
  canExport: boolean;
  canDownloadJson: boolean;
  onExportUnified: (signal: AbortSignal) => Promise<void>;
  onDownloadJson: () => void;
}) {
  const [exporting, setExporting] = useState(false);
  const notifyError = useNotifyError();
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  async function exportUnified() {
    const abort = new AbortController();
    controller.current = abort;
    setExporting(true);
    try {
      await onExportUnified(abort.signal);
    } catch (failure) {
      if (!abort.signal.aborted) {
        notifyError(failure instanceof ExportError ? failure.message : "No se pudo exportar la información. Intenta de nuevo.");
      }
    } finally {
      if (controller.current === abort) {
        controller.current = null;
        setExporting(false);
      }
    }
  }

  return (
    <section
      aria-label="Opciones de exportación"
      className="flex flex-row flex-wrap items-center justify-end gap-3 rounded-xl border border-gray-200 bg-white p-4 sm:flex-nowrap sm:p-5 dark:border-gray-800 dark:bg-white/3"
    >
      <Button type="button" variant="outline" size="lg" disabled={!canExport || exporting} aria-busy={exporting} onClick={() => void exportUnified()}>
        {exporting && <Spinner aria-hidden="true" role="presentation" />}
        {exporting ? "Exportando…" : "Exportar datos unidos"}
      </Button>
      <Button type="button" size="lg" className="shrink-0" disabled={!canDownloadJson} onClick={onDownloadJson}>
        <DocumentTextIcon aria-hidden="true" />
        Descargar archivos JSON
      </Button>
    </section>
  );
}
