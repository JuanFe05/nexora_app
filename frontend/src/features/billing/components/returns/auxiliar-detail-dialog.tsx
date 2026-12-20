import { FileText, History, Check, Plus, X } from "lucide-react";
import { ReturnDialogShell } from "./return-dialog-shell";
import { ReturnDialogSection as Section } from "./return-dialog-presentation";
import { DetailDialogSections } from "./detail-dialog-sections";
import { PreauditReviewDialog } from "./preaudit-review-dialog";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { ReturnReasonsPicker } from "./auxiliar-create-dialog";
import { Textarea } from "@/components/ui/textarea";
import { InlineAlert } from "@/components/shared/inline-alert";
import { useToast } from "@/components/shared/toast/use-toast";
import { acceptReturn, closeReturn, listReturnReasons, newReturn } from "../../api/returns-api";
import { errorMessage } from "../../sync-format";
import { EventTimeline } from "./return-detail-body";
import { ReturnHistoryDialog } from "./return-history-dialog";
import { useReturnDetail } from "./use-return-detail";

type Props = { readOnly?: boolean; id: string | null; onClose: () => void; onChanged: () => void };

/** Auxiliar view of one return: documents, versions, trace, and the review actions. */
export function AuxiliarDetailDialog({ id, onClose, onChanged, readOnly = false }: Props) {
  const toast = useToast();
  const [historyOpen, setHistoryOpen] = useState(false);
  const closeAll = () => { setHistoryOpen(false); onClose(); };
  const { detail, cycles, error, loading, reload, loadHistory, view } = useReturnDetail(id);
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [reasons, setReasons] = useState<import("../../return-types").ReturnReason[]>([]);
  useEffect(() => { if (rejecting) listReturnReasons().then(setReasons).catch(cause => setActionError(errorMessage(cause, "No se pudieron cargar los motivos."))); }, [rejecting]);
  const [general, setGeneral] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);

  async function run(action: () => Promise<unknown>, success: string) {
    if (busy || readOnly) return;
    setBusy(true);
    setActionError(null);
    try {
      await action();
      toast.success(success);
      setRejecting(false);
      setPicked([]);
      setGeneral("");
      onChanged();
      await reload();
    } catch (cause) {
      setActionError(errorMessage(cause, "No se pudo completar la acción."));
    } finally {
      setBusy(false);
    }
  }

  const canReject = picked.length > 0 && general.trim().length > 0;

  if (detail?.estado_revision && detail.estado_revision !== "APROBADA") return <PreauditReviewDialog readOnly={readOnly} id={id} onClose={onClose} onChanged={onChanged} />;

  return (
    <>
    <ReturnDialogShell open={Boolean(id) && !historyOpen} onOpenChange={(open) => { if (!open) closeAll(); }}
      title="Detalle de la devolución" description="Consulta los documentos devueltos, versiones recibidas y trazabilidad del proceso"
      headerIcon={<FileText aria-hidden="true" />} footer={detail && <div className="flex min-w-0 flex-wrap justify-end gap-3">
              {detail.estado === "REENVIADA" && !rejecting && (
                <>
                  <Button size="lg" type="button" variant="outline" disabled={busy || readOnly} onClick={() => setRejecting(true)}><Plus aria-hidden="true" />Nueva devolución</Button>
                  <Button size="lg" type="button" disabled={busy || readOnly || detail.es_propia} onClick={() => { if (!detail.es_propia) void run(() => acceptReturn(detail.id), "La corrección fue aceptada."); }}><Check aria-hidden="true" />Aceptar corrección</Button>
                </>
              )}
              {detail.estado === "REENVIADA" && rejecting && (
                <>
                  <Button size="lg" type="button" variant="outline" disabled={busy || readOnly} onClick={() => setRejecting(false)}><X aria-hidden="true" />Cancelar</Button>
                  <Button size="lg" type="button" disabled={busy || readOnly || !canReject}
                    onClick={() => run(() => newReturn(detail.id, { motivos: picked, observacion: general.trim() }), "Se registró la nueva devolución.")}>
                    <Plus aria-hidden="true" />Registrar nueva devolución
                  </Button>
                </>
              )}
              {detail.estado === "ACEPTADA" && (
                <Button size="lg" type="button" disabled={busy || readOnly} onClick={() => run(() => closeReturn(detail.id), "La devolución fue cerrada.")}><Check aria-hidden="true" />Cerrar devolución</Button>
              )}
</div>}>
        {loading && !detail && <p>Cargando…</p>}
        {error && <InlineAlert variant="error">{error}</InlineAlert>}
        {detail && (
          <>
            <DetailDialogSections detail={detail} />
            <Section title="Trazabilidad del proceso"><EventTimeline events={detail.eventos} />
              <Button type="button" variant="outline" size="sm" onClick={() => { setHistoryOpen(true); if (!cycles) void loadHistory(); }}><History aria-hidden="true" />Historial completo</Button>
            </Section>
            {rejecting && (
              <Section title="Motivos de devolución">
                <ReturnReasonsPicker reasons={reasons} selected={picked} onChange={setPicked} />
                <label>Observación de la devolución<Textarea required maxLength={2000} aria-label="Observación de la devolución" value={general} onChange={event => setGeneral(event.target.value)} /></label>
              </Section>
            )}
            {actionError && <InlineAlert variant="error">{actionError}</InlineAlert>}
            {(readOnly || detail.es_propia) && <InlineAlert variant="info">{detail.es_propia ? "No puedes gestionar una devolución que creaste" : "Mis devoluciones es de solo lectura."}</InlineAlert>}
          </>
        )}
    </ReturnDialogShell>
    <ReturnHistoryDialog cycles={cycles} open={Boolean(id) && historyOpen} onClose={closeAll} onBack={() => setHistoryOpen(false)} onView={view} />
    </>
  );
}
