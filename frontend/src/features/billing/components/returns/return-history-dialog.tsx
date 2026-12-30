import { useId, type ReactNode } from "react";
import { ArrowLeft, ClipboardCheck, Files, FileX, History } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsList, TabsPanel, TabsTrigger } from "@/components/ui/tabs";
import type { ReturnDetail } from "../../return-types";
import { Panel, RecordRows } from "../record-information";
import { DetailDialogSections } from "./detail-dialog-sections";
import { DocumentHeading, VersionLinks } from "./return-detail-body";
import { ReturnDialogShell } from "./return-dialog-shell";
import { ReturnStatusBadge } from "./return-status-badge";

export function ReturnHistoryDialog({ cycles, open, onClose, onBack, onView }: { cycles: ReturnDetail[] | null; open: boolean; onClose: () => void; onBack: () => void; onView: (id: string) => void }) {
  const ordered = cycles ? [...cycles].sort((a, b) => a.ciclo - b.ciclo) : [];
  return <ReturnDialogShell open={open} onOpenChange={value => { if (!value) onClose(); }}
    title="Historial completo" description="Consulta los ciclos del registro, desde el más antiguo."
    headerIcon={<History aria-hidden="true" className="size-5" />}
    wide
    footer={<Button type="button" variant="outline" size="lg" className="min-w-44" onClick={onBack}><ArrowLeft aria-hidden="true" />Volver al detalle</Button>}>
    {!cycles && <p className="flex items-center gap-2 py-10 text-gray-500 dark:text-gray-400"><Spinner aria-hidden="true" />Cargando historial…</p>}
    {cycles?.length === 0 && <EmptyState icon={<History className="size-6" />} message="No hay ciclos registrados." />}
    {ordered.length > 0 && <Tabs defaultValue={ordered[0].id}>
      <TabsList aria-label="Ciclos del registro">
        {ordered.map(cycle => <TabsTrigger key={cycle.id} value={cycle.id}>Ciclo {cycle.ciclo}</TabsTrigger>)}
      </TabsList>
      {ordered.map(cycle => <TabsPanel key={cycle.id} value={cycle.id} className="space-y-6 pt-5">
        <CyclePanel cycle={cycle} onView={onView} />
      </TabsPanel>)}
    </Tabs>}
  </ReturnDialogShell>;
}

function CyclePanel({ cycle, onView }: { cycle: ReturnDetail; onView: (id: string) => void }) {
  const id = useId();
  return <>
    <DetailDialogSections detail={cycle} />
    <Panel id={`${id}-documents`} title="Documentos corregidos / enviados en este ciclo" icon={<Files className="size-4" />}>
      {cycle.documentos.length
        ? <ul className="divide-y divide-gray-100 dark:divide-gray-800">
            {cycle.documentos.map(document => <li key={document.id} className="min-w-0 space-y-3 px-6 py-4">
              <DocumentHeading document={document} />
              <VersionLinks document={document} onView={onView} />
            </li>)}
          </ul>
        : <EmptyState icon={<FileX className="size-6" />} message="No hay documentos registrados en este ciclo." />}
    </Panel>
    <Panel id={`${id}-result`} title="Resultado del ciclo" icon={<ClipboardCheck className="size-4" />}>
      <div className="px-6 py-2"><RecordRows items={[
        ["Resultado de revisión", <span key="result" className="whitespace-pre-wrap">{cycle.resultado_revision || "Sin información"}</span>],
        ["Estado final", <ReturnStatusBadge key="status" status={cycle.estado} />],
      ]} /></div>
    </Panel>
  </>;
}

function EmptyState({ icon, message }: { icon: ReactNode; message: string }) {
  return <div className="flex flex-col items-center gap-3 px-6 py-8 text-center">
    <span aria-hidden="true" className="flex size-12 items-center justify-center rounded-full bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400">{icon}</span>
    <p className="text-sm text-gray-500 dark:text-gray-400">{message}</p>
  </div>;
}
