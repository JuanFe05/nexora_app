import { FileText, ExternalLink } from "lucide-react";
import { ReturnDialogShell } from "./return-dialog-shell";
import { DetailDialogSections, TraceabilityPanel } from "./detail-dialog-sections";
import { useState } from "react";
import { useNavigate } from "react-router";
import { billingSupports } from "../../resources";
import { Button } from "@/components/ui/button";
import { InlineAlert } from "@/components/shared/inline-alert";
import { ReturnHistoryDialog } from "./return-history-dialog";
import { useReturnDetail } from "./use-return-detail";
import { PERMISSIONS } from "@/features/auth/permissions";
import { useAuth } from "@/features/auth/use-auth";

type Props = { id: string | null; onClose: () => void; onChanged: () => void };

/** Consultation keeps notification deep links separate from correction management. */
export function AdvisorDetailDialog({ id, onClose }: Props) {
  const navigate = useNavigate();
  const [historyOpen, setHistoryOpen] = useState(false);
  const closeAll = () => { setHistoryOpen(false); onClose(); };
  const { detail, cycles, error, loading, loadHistory, view } = useReturnDetail(id);
  const canTrace = useAuth().hasPermission(PERMISSIONS.facturacionDevolucionesTrazabilidad);
  const editable = detail?.estado === "PENDIENTE" || detail?.estado === "EN_GESTION";

  return (
    <>
    <ReturnDialogShell open={Boolean(id) && !historyOpen} onOpenChange={(open) => { if (!open) closeAll(); }}
      title="Detalle de la devolución" description="Consulta los documentos devueltos, versiones recibidas y trazabilidad del proceso"
      wide headerIcon={<FileText aria-hidden="true" className="size-5" />} footer={detail && editable && <div className="flex min-w-0 flex-wrap justify-end gap-3"><Button size="lg" type="button" onClick={() => navigate(`${billingSupports.path}?devolucion=${encodeURIComponent(detail.id)}`)}><ExternalLink aria-hidden="true" />Gestionar en Envío de Soportes</Button></div>}>
        {loading && !detail && <p>Cargando…</p>}
        {error && <InlineAlert variant="error">{error}</InlineAlert>}
        {detail && (
          <>
            <DetailDialogSections detail={detail} />
            {canTrace && <TraceabilityPanel events={detail.eventos} onHistory={() => { setHistoryOpen(true); if (!cycles) void loadHistory(); }} />}
            {!editable && <InlineAlert variant="info">Esta devolución ya no admite cambios.</InlineAlert>}
          </>
        )}
    </ReturnDialogShell>
    <ReturnHistoryDialog cycles={cycles} open={Boolean(id) && historyOpen} onClose={closeAll} onBack={() => setHistoryOpen(false)} onView={view} />
    </>
  );
}
