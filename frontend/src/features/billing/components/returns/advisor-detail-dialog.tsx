import { useState } from "react";
import { useNavigate } from "react-router";
import { billingSupports } from "../../resources";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { InlineAlert } from "@/components/shared/inline-alert";
import { EventTimeline, ReturnSummary, RecordInformation, ReturnReasons } from "./return-detail-body";
import { ReturnHistoryDialog } from "./return-history-dialog";
import { useReturnDetail } from "./use-return-detail";

type Props = { id: string | null; onClose: () => void; onChanged: () => void };

/** Consultation keeps notification deep links separate from correction management. */
export function AdvisorDetailDialog({ id, onClose }: Props) {
  const navigate = useNavigate();
  const [historyOpen, setHistoryOpen] = useState(false);
  const closeAll = () => { setHistoryOpen(false); onClose(); };
  const { detail, cycles, error, loading, loadHistory, view } = useReturnDetail(id);
  const editable = detail?.estado === "PENDIENTE" || detail?.estado === "EN_GESTION";

  return (
    <>
    <Dialog open={Boolean(id) && !historyOpen} onOpenChange={(open) => { if (!open) closeAll(); }}>
      <DialogContent className="flex max-h-[90vh] min-w-0 flex-col overflow-hidden sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Detalle de la devolución</DialogTitle>
          <DialogDescription>Consulta los documentos devueltos, versiones recibidas y trazabilidad del proceso</DialogDescription>
        </DialogHeader>
        {loading && !detail && <p>Cargando…</p>}
        {error && <InlineAlert variant="error">{error}</InlineAlert>}
        {detail && (
          <div className="min-h-0 min-w-0 space-y-6 overflow-y-auto overflow-x-hidden pr-4">
            <ReturnSummary detail={detail} />
            <RecordInformation detail={detail} />
            <ReturnReasons detail={detail} />
            <section className="space-y-3"><h3 className="font-semibold">Trazabilidad del proceso</h3><EventTimeline events={detail.eventos} /></section>
            <div className="flex flex-wrap items-center gap-4">
              <Button type="button" variant="outline" size="sm" onClick={() => { setHistoryOpen(true); if (!cycles) void loadHistory(); }}>Historial completo</Button>
              {editable ? <Button type="button" onClick={() => navigate(`${billingSupports.path}?devolucion=${encodeURIComponent(detail.id)}`)}>Gestionar en Envío de Soportes</Button> : <InlineAlert variant="info">Esta devolución ya no admite cambios.</InlineAlert>}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
    <ReturnHistoryDialog cycles={cycles} open={Boolean(id) && historyOpen} onClose={closeAll} onBack={() => setHistoryOpen(false)} onView={view} />
    </>
  );
}
