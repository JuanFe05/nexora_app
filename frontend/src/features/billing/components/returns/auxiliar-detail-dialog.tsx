import { FileText, Check, Plus, X } from "lucide-react";
import { ReturnDialogShell } from "./return-dialog-shell";
import { Panel } from "../record-information";
import { DetailDialogSections, TraceabilityPanel } from "./detail-dialog-sections";
import { PreauditReviewDialog } from "./preaudit-review-dialog";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { ReturnReasonsPicker } from "./auxiliar-create-dialog";
import { Textarea } from "@/components/ui/textarea";
import { InlineAlert } from "@/components/shared/inline-alert";
import { useToast } from "@/components/shared/toast/use-toast";
import { acceptReturn, listReturnReasons, newReturn } from "../../api/returns-api";
import { errorMessage } from "../../sync-format";
import { ReturnHistoryDialog } from "./return-history-dialog";
import { useReturnDetail } from "./use-return-detail";
import { PERMISSIONS } from "@/features/auth/permissions";
import { useAuth } from "@/features/auth/use-auth";

type Props = { readOnly?: boolean; id: string | null; onClose: () => void; onChanged: () => void };

/** Auxiliar view of one return: documents, versions, trace, and the review actions. */
export function AuxiliarDetailDialog({ id, onClose, onChanged, readOnly = false }: Props) {
  const toast = useToast();
  const [historyOpen, setHistoryOpen] = useState(false);
  const closeAll = () => { setHistoryOpen(false); onClose(); };
  const { detail, cycles, error, loading, reload, loadHistory, view } = useReturnDetail(id);
  const canTrace = useAuth().hasPermission(PERMISSIONS.facturacionDevolucionesTrazabilidad);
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
      wide headerIcon={<FileText aria-hidden="true" className="size-5" />} footer={detail && <div className="flex min-w-0 flex-wrap justify-end gap-3">
              {detail.estado === "REENVIADA" && !rejecting && (
                <>
                  <Button size="lg" type="button" variant="outline" disabled={busy || readOnly} onClick={() => setRejecting(true)}><Plus aria-hidden="true" />Nueva devolución</Button>
                  <Button size="lg" type="button" disabled={busy || readOnly} onClick={() => { void run(() => acceptReturn(detail.id), "La corrección fue aceptada."); }}><Check aria-hidden="true" />Aceptar corrección</Button>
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
</div>}>
        {loading && !detail && <p>Cargando…</p>}
        {error && <InlineAlert variant="error">{error}</InlineAlert>}
        {detail && (
          <>
            <DetailDialogSections detail={detail} />
            {canTrace && <TraceabilityPanel events={detail.eventos} onHistory={() => { setHistoryOpen(true); if (!cycles) void loadHistory(); }} />}
            {rejecting && (
              <Panel id="return-new-cycle" title="Motivos de devolución" icon={<Plus className="size-4" />}>
                <div className="space-y-4 p-4">
                  <ReturnReasonsPicker reasons={reasons} selected={picked} onChange={setPicked} />
                  <label>Observación de la devolución<Textarea required maxLength={2000} aria-label="Observación de la devolución" value={general} onChange={event => setGeneral(event.target.value)} /></label>
                </div>
              </Panel>
            )}
            {actionError && <InlineAlert variant="error">{actionError}</InlineAlert>}
            {readOnly && <InlineAlert variant="info">Mis devoluciones es de solo lectura.</InlineAlert>}
          </>
        )}
    </ReturnDialogShell>
    <ReturnHistoryDialog cycles={cycles} open={Boolean(id) && historyOpen} onClose={closeAll} onBack={() => setHistoryOpen(false)} onView={view} />
    </>
  );
}
