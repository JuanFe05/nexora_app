import { CheckCircle2, FileText, Send, XCircle } from "lucide-react";
import type { FileImportItem } from "@/components/shared/file-import";
import { InlineAlert } from "@/components/shared/inline-alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { formatSize } from "../support-types";

import type { deriveSupportUploadState } from "../support-upload-state";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  sending: boolean;
  items: readonly FileImportItem[];
  gateError: string | null;
  uploadState?: ReturnType<typeof deriveSupportUploadState>;
};

/** Presentation only: validation belongs to useFileImport; sending belongs to the page. */
export function SupportSendConfirmDialog({ open, onOpenChange, onConfirm, sending, items, gateError, uploadState }: Props) {
  const invalid = items.some(item => item.status === "invalid");
  const error = gateError ?? (invalid ? "Corrija o quite los archivos con error para poder enviar." : null);
  const ready = items.some(item => item.status === "selected" || item.status === "failed");
  const loading = uploadState?.uploadingRequired.map(slot => `${slot.title} se está cargando. Espera a que finalice.`).join(" ");
  return (
    <Dialog open={open} onOpenChange={next => { if (!sending) onOpenChange(next); }}>
      <DialogContent aria-busy={sending} className="flex max-h-[90dvh] min-w-0 flex-col gap-6 overflow-hidden shadow-theme-sm sm:max-w-[900px]">
        <header className="flex shrink-0 items-center gap-4 pe-8">
          <span aria-hidden="true" className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-500 dark:bg-brand-500/10 dark:text-brand-400"><Send className="size-6" /></span>
          <div className="min-w-0">
            <DialogTitle className="text-xl font-semibold text-gray-800 dark:text-white/90">Confirmar envío de soportes</DialogTitle>
            <DialogDescription className="mt-1 text-sm">Verifica los documentos que se enviarán al repositorio.</DialogDescription>
          </div>
        </header>
        <section aria-labelledby="support-send-documents" className="flex min-h-0 min-w-0 flex-col gap-3">
          <h3 id="support-send-documents" className="shrink-0 font-semibold text-gray-800 dark:text-white/90">Documentos a enviar ({items.length})</h3>
          <ul className="min-h-0 flex flex-col gap-3 overflow-y-auto">
            {items.map(item => (
              <li key={item.id} className="flex min-w-0 flex-col gap-3 rounded-xl border border-gray-200 bg-gray-50 p-4 sm:flex-row sm:items-center dark:border-gray-800 dark:bg-white/[0.03]">
                <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-white text-red-500 shadow-theme-xs dark:bg-gray-900 dark:text-red-400"><FileText className="size-5" /></span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="brand">{item.slotId.split(":")[0]}</Badge>
                    <span className="text-xs text-gray-500 dark:text-gray-400">{formatSize(item.file.size)}</span>
                  </div>
                  <p className="mt-1.5 break-all text-sm font-medium text-gray-800 dark:text-white/90">{item.file.name}</p>
                </div>
                {item.status === "selected" ? (
                  <Badge variant="success" className="gap-1.5 self-start px-3 py-1 sm:self-center"><CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />Listo para enviar</Badge>
                ) : (
                  <span className={`flex w-full min-w-0 items-center gap-1.5 break-words text-xs sm:w-auto sm:max-w-[35%] ${item.status === "invalid" || item.status === "failed" ? "text-red-600 dark:text-red-400" : "text-gray-500 dark:text-gray-400"}`}>
                    {item.status === "invalid" || item.status === "failed" ? <><XCircle aria-hidden="true" className="size-4 shrink-0" />{item.status === "failed" ? `Error de carga: ${item.slotId.split(":")[0]}` : item.message ?? "Error del documento"}</> : item.status === "uploading" || uploadState?.slots.find(slot => slot.id === item.slotId)?.state === "uploading" ? "Cargando…" : "Cargado correctamente"}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
        {loading && <InlineAlert variant="info">{loading}</InlineAlert>}
        {error && <InlineAlert variant="error">{error}</InlineAlert>}
        <footer className="flex shrink-0 flex-col-reverse gap-3 border-t border-gray-200 pt-5 sm:flex-row sm:justify-end dark:border-gray-800">
          <Button type="button" size="xl" variant="outline" className="w-full sm:w-44" disabled={sending} onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button type="button" size="xl" className="w-full sm:w-44" disabled={sending || !!error || !ready || (uploadState !== undefined && !uploadState.canConfirm)} onClick={onConfirm}>{sending && <Spinner aria-hidden="true" />}{sending ? "Enviando…" : "Enviar soportes"}</Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
