import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FileText } from "lucide-react";
import { ReturnDialogShell } from "./return-dialog-shell";
import { DetailDialogSections } from "./detail-dialog-sections";
import type { ReturnDetail } from "../../return-types";
import { DocumentHeading, VersionLinks } from "./return-detail-body";
import { ReturnStatusBadge } from "./return-status-badge";

export function ReturnHistoryDialog({ cycles, open, onClose, onBack, onView }: { cycles: ReturnDetail[] | null; open: boolean; onClose: () => void; onBack: () => void; onView: (id: string) => void }) {
  return <ReturnDialogShell open={open} onOpenChange={value => { if (!value) onClose(); }}
    title="Historial completo" description="Consulta los ciclos del registro, desde el más antiguo."
    headerIcon={<FileText aria-hidden="true" />}
    footer={<Button type="button" variant="outline" size="lg" onClick={onBack}>Volver al detalle</Button>}>
        {!cycles && <p>Cargando historial…</p>}
        {cycles?.length === 0 && <p>No hay ciclos registrados.</p>}
        {cycles && [...cycles].sort((a,b) => a.ciclo - b.ciclo).map(cycle => <Card key={cycle.id} role="article" className="min-w-0 break-words">
          <h3 className="font-semibold">Ciclo {cycle.ciclo}</h3>
          <DetailDialogSections detail={cycle} />
          <h4 className="font-semibold">Documentos corregidos / enviados en este ciclo</h4>
          {cycle.documentos.map(doc => <div key={doc.id} className="min-w-0"><DocumentHeading document={doc} /><VersionLinks document={doc} onView={onView} /></div>)}
          {!cycle.documentos.length && <p>No hay documentos registrados en este ciclo.</p>}
          <p className="whitespace-pre-wrap break-words">Resultado de revisión: {cycle.resultado_revision || "Sin información"}</p>
          <div>Estado final: <ReturnStatusBadge status={cycle.estado} /></div>
        </Card>)}
  </ReturnDialogShell>;
}
