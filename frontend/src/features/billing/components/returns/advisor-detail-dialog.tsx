import { FileText, ExternalLink } from "lucide-react";
import { ReturnDialogShell } from "./return-dialog-shell";
import { DetailDialogSections, TraceabilityPanel } from "./detail-dialog-sections";
import { useEffect, useState } from "react";
import { useToast } from "@/components/shared/toast/use-toast";
import { reassignReturn } from "../../api/returns-api";
import { errorMessage } from "../../sync-format";
import { ReassignAdvisorSelect } from "./reassign-advisor-select";
import { useNavigate } from "react-router";
import { billingSupports } from "../../resources";
import { Button } from "@/components/ui/button";
import { InlineAlert } from "@/components/shared/inline-alert";
import { ReturnHistoryDialog } from "./return-history-dialog";
import { useReturnDetail } from "./use-return-detail";
import { useCanTrace } from "../../use-can-see-creator";
import { useAuth } from "@/features/auth/use-auth";

type Props = { id: string | null; onClose: () => void; onChanged: () => void };

/** Consultation keeps notification deep links separate from correction management. */
export function AdvisorDetailDialog({ id, onClose, onChanged }: Props) {
  const navigate = useNavigate();
  const [historyOpen, setHistoryOpen] = useState(false);
  const closeAll = () => { setHistoryOpen(false); onClose(); };
  const { detail, cycles, error, loading, reload, loadHistory, view } = useReturnDetail(id);
  const toast = useToast();
  const [assignee, setAssignee] = useState("");
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const { roles, user } = useAuth();
  const canTrace = useCanTrace();
  const teamReturn = Boolean(roles?.includes("COOR_ASESORES")) && detail?.id_asignado !== user?.id;
  const editable = detail?.estado === "PENDIENTE" || detail?.estado === "EN_GESTION";

  useEffect(() => { setAssignee(""); setActionError(null); }, [id, detail?.id_asignado]);
  const reassignable = Boolean(detail?.puede_reasignar);
  const changed = reassignable && assignee !== "" && assignee !== detail?.id_asignado;
  async function reassign() {
    if (!detail || !changed || saving) return;
    setSaving(true); setActionError(null);
    try {
      const { visible } = await reassignReturn(detail.id, assignee);
      toast.success("La devolución fue reasignada correctamente.");
      onChanged();
      if (!visible) closeAll();
      else { await reload(true); if (cycles) await loadHistory(); }
    } catch (cause) { setActionError(errorMessage(cause, "No se pudo reasignar la devolución.")); }
    finally { setSaving(false); }
  }
  const manageable = Boolean(editable && !teamReturn);

  return (
    <>
    <ReturnDialogShell open={Boolean(id) && !historyOpen} onOpenChange={(open) => { if (!open) closeAll(); }}
      title="Detalle de la devolución" description="Consulta los documentos devueltos, versiones recibidas y trazabilidad del proceso"
      wide headerIcon={<FileText aria-hidden="true" className="size-5" />} closeDisabled={saving} footer={detail && (manageable || reassignable) && <div className="flex min-w-0 flex-wrap justify-end gap-3">
        {reassignable && <Button size="lg" type="button" disabled={!changed || saving} onClick={() => void reassign()}>{saving ? "Guardando…" : "Reasignar asesor"}</Button>}
        {manageable && <Button size="lg" type="button" variant={reassignable ? "outline" : "default"} onClick={() => navigate(`${billingSupports.path}?devolucion=${encodeURIComponent(detail.id)}`)}><ExternalLink aria-hidden="true" />Gestionar en Envío de Soportes</Button>}
      </div>}>
        {loading && !detail && <p>Cargando…</p>}
        {error && <InlineAlert variant="error">{error}</InlineAlert>}
        {detail && (
          <>
            {actionError && <InlineAlert variant="error">{actionError}</InlineAlert>}
            <DetailDialogSections detail={detail} advisorField={reassignable
              ? <ReassignAdvisorSelect value={assignee || detail.id_asignado || ""} currentName={detail.asignado_a} disabled={saving} onChange={setAssignee} onError={setActionError} />
              : undefined} />
            {canTrace && <TraceabilityPanel events={detail.eventos} onHistory={() => { setHistoryOpen(true); if (!cycles) void loadHistory(); }} />}
            {!editable && <InlineAlert variant="info">Esta devolución ya no admite cambios.</InlineAlert>}
          </>
        )}
    </ReturnDialogShell>
    <ReturnHistoryDialog cycles={cycles} open={Boolean(id) && historyOpen} onClose={closeAll} onBack={() => setHistoryOpen(false)} onView={view} />
    </>
  );
}
