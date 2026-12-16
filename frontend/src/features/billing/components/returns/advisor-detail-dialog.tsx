import { useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FileImport, useFileImport, type FileImportItem, type FileImportSlot } from "@/components/shared/file-import";
import { InlineAlert } from "@/components/shared/inline-alert";
import { useToast } from "@/components/shared/toast/use-toast";
import { getReturn, resendReturn, uploadCorrection } from "../../api/returns-api";
import { formatSize, validatePdf } from "../../support-types";
import { errorMessage } from "../../sync-format";
import { DocumentHeading, EventTimeline, ReturnSummary, VersionLinks } from "./return-detail-body";
import { useReturnDetail } from "./use-return-detail";

const MAX_BYTES = 20 * 1024 * 1024;
type Props = { id: string | null; onClose: () => void; onChanged: () => void };

/** Advisor view of one return: only the returned documents can be replaced, then resent together. */
export function AdvisorDetailDialog({ id, onClose, onChanged }: Props) {
  const toast = useToast();
  const { detail, cycles, error, loading, reload, loadHistory, view } = useReturnDetail(id);
  const [sending, setSending] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const busy = useRef(false);

  const editable = detail?.estado === "PENDIENTE" || detail?.estado === "EN_GESTION";
  const slots = useMemo<FileImportSlot[]>(() => (detail ? detail.documentos : []).map((document) => ({
    id: document.id, title: document.tipo_soporte, subtitle: document.motivo ?? undefined, ariaLabel: `Corrección de ${document.tipo_soporte}`,
    inputLabel: `Seleccionar PDF corregido para ${document.tipo_soporte}`, selectLabel: `Seleccionar archivo PDF de ${document.tipo_soporte}`,
    accept: [".pdf"], maxFiles: 1, hideHint: true, maxBytes: MAX_BYTES, required: true,
    satisfied: document.estado === "CORREGIDO", disabled: !editable,
  })), [detail, editable]);
  const files = useFileImport({ slots, validateContent: (file) => validatePdf(file, MAX_BYTES) });

  /** Uploads only `targets`; resends once every returned document has a stored correction. */
  async function send(targets: FileImportItem[]) {
    if (!detail || busy.current) return;
    const covered = new Set([...detail.documentos.filter((entry) => entry.estado === "CORREGIDO").map((entry) => entry.id), ...files.items.filter((entry) => entry.status !== "invalid").map((entry) => entry.slotId)]);
    const missing = detail.documentos.filter((entry) => !covered.has(entry.id));
    if (missing.length > 0) { setProblem(`Falta el documento corregido de: ${missing.map((entry) => entry.tipo_soporte).join(", ")}.`); return; }
    if (files.items.some((entry) => entry.status === "invalid")) { setProblem("Corrija o elimine los archivos inválidos antes de enviar."); return; }
    if (!confirmed) { setProblem("Confirme que los documentos corresponden a los soportes solicitados."); return; }
    setProblem(null);
    busy.current = true;
    setSending(true);
    let failures = 0;
    try {
      for (const item of targets) {
        files.patch(item.id, { status: "uploading", message: undefined });
        try {
          await uploadCorrection(detail.id, item.slotId, item.file);
          files.patch(item.id, { status: "success", message: "Corrección almacenada." });
        } catch (cause) {
          failures += 1;
          files.patch(item.id, { status: "failed", message: errorMessage(cause, "No se pudo enviar el archivo.") });
        }
      }
      if (failures > 0) { toast.error("Algunos archivos no se pudieron enviar. Reintente solo los que fallaron."); return; }
      const fresh = await getReturn(detail.id);
      if (fresh.documentos.some((entry) => entry.estado !== "CORREGIDO")) { await reload(); return; }
      await resendReturn(detail.id);
      toast.success("Los soportes corregidos fueron reenviados al auxiliar de facturación.");
      files.clear();
      setConfirmed(false);
      onChanged();
      await reload();
    } catch (cause) {
      toast.error(errorMessage(cause, "No se pudo reenviar la devolución."));
      await reload().catch(() => undefined);
    } finally {
      busy.current = false;
      setSending(false);
    }
  }

  return (
    <Dialog open={Boolean(id)} onOpenChange={(open) => { if (!open && !sending) { files.clear(); setConfirmed(false); setProblem(null); onClose(); } }}>
      <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Gestionar devolución</DialogTitle>
          <DialogDescription>Reemplace únicamente los documentos devueltos; los demás soportes permanecen sin cambios.</DialogDescription>
        </DialogHeader>
        {loading && !detail && <p>Cargando…</p>}
        {error && <InlineAlert variant="error">{error}</InlineAlert>}
        {detail && (
          <div className="space-y-5">
            <ReturnSummary detail={detail} />
            <ul className="space-y-3" aria-label="Documentos devueltos">
              {detail.documentos.map((document) => (
                <li key={document.id} className="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
                  <DocumentHeading document={document} />
                  <VersionLinks document={document} onView={view} />
                </li>
              ))}
            </ul>
            {editable ? (
              <>
                <FileImport
                  title="Documentos corregidos" description={`Formato aceptado: PDF, máximo ${formatSize(MAX_BYTES)} por archivo.`}
                  slots={slots} items={files.items} columns={3} hideMissingHint pending={sending}
                  onAdd={(slotId, picked) => void files.add(slotId, picked)} onRemove={files.remove} onReplace={(itemId, file) => void files.replace(itemId, file)}
                  onRetry={(item) => void send([item])} onSubmit={() => void send(files.pending)} onCancel={() => files.clear()}
                  submitLabel="Enviar nuevamente" pendingLabel="Enviando…" cancelLabel="Limpiar selección"
                />
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox checked={confirmed} onCheckedChange={(checked) => setConfirmed(checked === true)} aria-label="Confirmo que los documentos corresponden a los soportes solicitados" />
                  Confirmo que los documentos seleccionados corresponden a los soportes solicitados.
                </label>
                {problem && <InlineAlert variant="error">{problem}</InlineAlert>}
              </>
            ) : (
              <InlineAlert variant="info">Esta devolución ya no admite cambios.</InlineAlert>
            )}
            <div>
              <h3 className="mb-2 text-sm font-semibold text-gray-800 dark:text-white/90">Trazabilidad</h3>
              <EventTimeline events={detail.eventos} />
            </div>
            <div>
              <Button type="button" variant="outline" size="sm" onClick={loadHistory}>Historial completo</Button>
              {cycles && (
                <ol className="mt-2 space-y-1 text-sm" aria-label="Ciclos de la devolución">
                  {cycles.map((cycle) => (
                    <li key={cycle.id}>Ciclo {cycle.ciclo} · {cycle.estado} · {cycle.motivo_general}</li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
