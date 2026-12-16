import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { InlineAlert } from "@/components/shared/inline-alert";
import { useToast } from "@/components/shared/toast/use-toast";
import { acceptReturn, closeReturn, newReturn } from "../../api/returns-api";
import { errorMessage } from "../../sync-format";
import { DocumentHeading, EventTimeline, ReturnSummary, VersionLinks } from "./return-detail-body";
import { useReturnDetail } from "./use-return-detail";

type Props = { id: string | null; onClose: () => void; onChanged: () => void };

/** Auxiliar view of one return: documents, versions, trace, and the review actions. */
export function AuxiliarDetailDialog({ id, onClose, onChanged }: Props) {
  const toast = useToast();
  const { detail, cycles, error, loading, reload, loadHistory, view } = useReturnDetail(id);
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  /** Document id → new observation, for the documents rejected in a new return. */
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);

  async function run(action: () => Promise<unknown>, success: string) {
    if (busy) return;
    setBusy(true);
    setActionError(null);
    try {
      await action();
      toast.success(success);
      setRejecting(false);
      setPicked({});
      setGeneral("");
      onChanged();
      await reload();
    } catch (cause) {
      setActionError(errorMessage(cause, "No se pudo completar la acción."));
    } finally {
      setBusy(false);
    }
  }

  const pickedIds = Object.keys(picked);
  const canReject = pickedIds.length > 0 && pickedIds.every((documentId) => picked[documentId].trim()) && general.trim().length > 0;

  return (
    <Dialog open={Boolean(id)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Detalle de la devolución</DialogTitle>
          <DialogDescription>Documentos devueltos, versiones recibidas y trazabilidad.</DialogDescription>
        </DialogHeader>
        {loading && !detail && <p>Cargando…</p>}
        {error && <InlineAlert variant="error">{error}</InlineAlert>}
        {detail && (
          <div className="space-y-5">
            <ReturnSummary detail={detail} />
            <ul className="space-y-3" aria-label="Documentos devueltos">
              {detail.documentos.map((document) => (
                <li key={document.id} className="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
                  {rejecting && detail.estado === "REENVIADA" && (
                    <label className="mb-2 flex items-center gap-2 text-sm">
                      <Checkbox checked={document.id in picked} aria-label={`Devolver de nuevo ${document.tipo_soporte}`}
                        onCheckedChange={(checked) => setPicked((current) => {
                          const next = { ...current };
                          if (checked === true) next[document.id] = ""; else delete next[document.id];
                          return next;
                        })} />
                      Devolver de nuevo
                    </label>
                  )}
                  <DocumentHeading document={document} />
                  <VersionLinks document={document} onView={view} />
                  {document.id in picked && (
                    <Textarea className="mt-2 min-h-20" aria-label={`Nueva observación de ${document.tipo_soporte}`} placeholder="Nueva observación obligatoria" value={picked[document.id]}
                      onChange={(event) => setPicked((current) => ({ ...current, [document.id]: event.target.value }))} />
                  )}
                </li>
              ))}
            </ul>
            {rejecting && (
              <Textarea aria-label="Motivo general de la nueva devolución" placeholder="Motivo general obligatorio" value={general} onChange={(event) => setGeneral(event.target.value)} />
            )}
            {actionError && <InlineAlert variant="error">{actionError}</InlineAlert>}
            <div>
              <h3 className="mb-2 text-sm font-semibold text-gray-800 dark:text-white/90">Trazabilidad</h3>
              <EventTimeline events={detail.eventos} />
            </div>
            <div>
              <Button type="button" variant="outline" size="sm" onClick={loadHistory}>Historial completo</Button>
              {cycles && (
                <ol className="mt-2 space-y-1 text-sm" aria-label="Ciclos de la devolución">
                  {cycles.map((cycle) => (
                    <li key={cycle.id}>Ciclo {cycle.ciclo} · {cycle.estado} · {cycle.motivo_general} · {cycle.documentos.map((entry) => entry.tipo_soporte).join(", ")}</li>
                  ))}
                </ol>
              )}
            </div>
            <DialogFooter>
              {detail.estado === "REENVIADA" && !rejecting && (
                <>
                  <Button type="button" variant="outline" disabled={busy} onClick={() => setRejecting(true)}>Nueva devolución</Button>
                  <Button type="button" disabled={busy} onClick={() => run(() => acceptReturn(detail.id), "La corrección fue aceptada.")}>Aceptar corrección</Button>
                </>
              )}
              {detail.estado === "REENVIADA" && rejecting && (
                <>
                  <Button type="button" variant="outline" disabled={busy} onClick={() => setRejecting(false)}>Cancelar</Button>
                  <Button type="button" disabled={busy || !canReject}
                    onClick={() => run(() => newReturn(detail.id, { motivo_general: general.trim(), documentos: pickedIds.map((documentId) => ({ id_documento: documentId, observacion: picked[documentId].trim() })) }), "Se registró la nueva devolución.")}>
                    Registrar nueva devolución
                  </Button>
                </>
              )}
              {detail.estado === "ACEPTADA" && (
                <Button type="button" disabled={busy} onClick={() => run(() => closeReturn(detail.id), "La devolución fue cerrada.")}>Cerrar devolución</Button>
              )}
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
