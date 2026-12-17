import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import type { ReturnDetail } from "../../return-types";
import { RecordInformation, ReturnReasons, DocumentHeading, VersionLinks } from "./return-detail-body";
import { ReturnStatusBadge } from "./return-status-badge";

export function ReturnHistoryDialog({ cycles, open, onClose, onBack, onView }: { cycles: ReturnDetail[] | null; open: boolean; onClose: () => void; onBack: () => void; onView: (id: string) => void }) {
  return <Dialog open={open} onOpenChange={value => { if (!value) onClose(); }}>
    <DialogContent className="flex max-h-[85vh] min-w-0 flex-col overflow-hidden sm:max-w-4xl">
      <DialogHeader><DialogTitle>Historial completo</DialogTitle><DialogDescription>Consulta los ciclos del registro, desde el más antiguo.</DialogDescription></DialogHeader>
      <div className="min-h-0 min-w-0 space-y-5 overflow-y-auto overflow-x-hidden pr-4">
        {!cycles && <p>Cargando historial…</p>}
        {cycles?.length === 0 && <p>No hay ciclos registrados.</p>}
        {cycles && [...cycles].sort((a,b) => a.ciclo - b.ciclo).map(cycle => <Card key={cycle.id} role="article" className="min-w-0 break-words">
          <h3 className="font-semibold">Ciclo {cycle.ciclo}</h3>
          <RecordInformation detail={cycle} /><ReturnReasons detail={cycle} />
          <h4 className="font-semibold">Documentos corregidos / enviados en este ciclo</h4>
          {cycle.documentos.map(doc => <div key={doc.id} className="min-w-0"><DocumentHeading document={doc} /><VersionLinks document={doc} onView={onView} /></div>)}
          {!cycle.documentos.length && <p>No hay documentos registrados en este ciclo.</p>}
          <p className="whitespace-pre-wrap break-words">Resultado de revisión: {cycle.resultado_revision || "Sin información"}</p>
          <div>Estado final: <ReturnStatusBadge status={cycle.estado} /></div>
        </Card>)}
      </div>
      <DialogFooter><Button type="button" variant="outline" onClick={onBack}>Volver al detalle</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}
