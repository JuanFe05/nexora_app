import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BackLink } from "@/components/shared/back-link";
import { PageHeader } from "@/components/shared/page-header";
import { PageMeta } from "@/components/shared/page-meta";
import { DocumentTextIcon } from "@/icons";
import { SupportRecordCard } from "../components/support-record-card";
import { SupportReturnPanel } from "../components/support-return-panel";
import { InlineAlert } from "@/components/shared/inline-alert";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { FileImport } from "@/components/shared/file-import";
import { billingReturns } from "../resources";
import { formatDateTime } from "../format-datetime";
import { formatSize } from "../support-types";
import { useSupportReturn } from "./use-support-return";

export function SupportReturnMode({ id }: { id: string }) {
  const state = useSupportReturn(id);
  const { detail, files } = state;
  // Only files already stored in this cycle are shown as received; previous cycles stay in the history.
  const existing = Object.fromEntries([...state.cycleUploads].map(([key, doc]) => {
    const latest = doc.versiones.filter(version => version.origen === "CORRECCION").at(-1);
    return [key.startsWith("OTROS:") ? key : doc.tipo_soporte, { name: latest?.nombre_archivo ?? "", detail: `Fecha de envío: ${formatDateTime(latest?.fecha ?? null)}` }];
  }));
  const description = "Corrija los soportes observados y realice el reenvío para una nueva revisión";
  return <div className="flex min-w-0 flex-col gap-6">
    <PageMeta description={description} />
    <PageHeader icon={DocumentTextIcon} title="Gestión de devolución" description={description} />
    {state.editable && <div><Badge variant="warning">Devolución pendiente de gestión</Badge></div>}
    {state.editable && <InlineAlert variant="info">Cargue nuevamente todos los soportes del registro. Los archivos de envíos anteriores se conservan en el historial y no cuentan como recibidos para este reenvío.</InlineAlert>}
    <BackLink to={billingReturns.path} disabled={state.sending}>Volver a Mis devoluciones</BackLink>
    {!detail && !state.error && <p role="status">Cargando devolución…</p>}
    {state.error && <InlineAlert variant="error">{state.error}</InlineAlert>}
    {(state.resendFailed || state.storedComplete) && state.editable && <Button type="button" disabled={state.sending || files.items.some(item => item.status !== "success")} onClick={() => void state.retryResend()}>{state.resendFailed ? "Reintentar reenvío" : "Reenviar soportes ya cargados"}</Button>}
    {detail && <>
      <SupportRecordCard returnContext={detail} />
      <SupportReturnPanel detail={detail} />
      {!state.editable ? <InlineAlert variant="info">Esta devolución ya no admite cambios. Puede consultar los soportes y volver a Mis devoluciones.</InlineAlert> : <Card>
        <FileImport existing={existing} correctionLabels title="Carga de soportes" description={`Formato aceptado: PDF, máximo ${formatSize(state.limit)} por archivo.`}
          slots={state.slots} items={files.items} columns={4} hideMissingHint pending={state.sending}
          onAdd={(slot, picked) => void files.add(slot, picked)} onRemove={files.remove} onReplace={(id, file) => void files.replace(id, file)}
          onRetry={item => void state.send([item])} onSubmit={() => state.setConfirmOpen(true)} onCancel={files.clear}
          addCard={state.canAddOther ? { title: "Agregar otro documento", description: "Puedes agregar hasta 3 documentos adicionales (OTROS)", onClick: state.addOther } : undefined}
          submitLabel="Enviar nuevamente" pendingLabel="Enviando…" cancelLabel="Limpiar selección" />
      </Card>}
    </>}
    <ConfirmDialog open={state.confirmOpen} onOpenChange={open => { if (!state.sending) state.setConfirmOpen(open); }} title="Confirmar reenvío de correcciones"
      description="Se almacenarán las correcciones conservando las versiones anteriores y se reenviará la devolución al auxiliar de facturación." confirmLabel="Enviar nuevamente" pending={state.sending} onConfirm={() => void state.send(files.pending)} />
  </div>;
}
