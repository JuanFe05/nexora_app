import { ClipboardCheck, MessageSquareText, Tags } from "lucide-react";
import { ExpandableText } from "@/components/shared/expandable-text";
import { InlineAlert } from "@/components/shared/inline-alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { Panel, RecordInformationCard } from "../record-information";
import { ReasonBadgeList, type InfoItem } from "./return-dialog-presentation";

/** «Confirmación de devolución»: read-only review in its own modal; nothing is created before confirming. */
export function CreateReturnConfirmDialog({ open, saving, error, items, reasons, observation, onBack, onConfirm }: {
  open: boolean; saving: boolean; error: string | null; items: InfoItem[]; reasons: string[]; observation: string;
  onBack: () => void; onConfirm: () => void;
}) {
  // Closing (X or Escape) means «Volver»; a click outside does not dismiss the review.
  return <Dialog open={open} disablePointerDismissal onOpenChange={next => { if (!next && !saving) onBack(); }}>
    <DialogContent className="w-[90vw] max-w-[90vw] sm:max-w-[min(90vw,1200px)]">
      <DialogHeader className="shrink-0 flex-row items-center gap-3 pe-8">
        <span aria-hidden="true" className="flex size-11 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-500 dark:bg-brand-500/15 dark:text-brand-400"><ClipboardCheck className="size-5" /></span>
        <div className="min-w-0 space-y-1">
          <DialogTitle>Confirmación de devolución</DialogTitle>
          <DialogDescription>Verifique la información antes de confirmar.</DialogDescription>
        </div>
      </DialogHeader>
      <DialogBody className="space-y-5 pe-1">
        {error && <InlineAlert variant="error">{error}</InlineAlert>}
        <RecordInformationCard id="return-confirm-record" items={items} />
        <Panel id="return-confirm-reasons" title="Motivos de devolución seleccionados" icon={<Tags className="size-4" />} className="shrink-0">
          <div className="px-6 py-4"><ReasonBadgeList names={reasons} /></div>
        </Panel>
        <Panel id="return-confirm-observation" title="Observación registrada" icon={<MessageSquareText className="size-4" />} className="shrink-0">
          <div className="px-6 py-4"><ExpandableText text={observation} /></div>
        </Panel>
        <p className="text-xs text-gray-500 dark:text-gray-400">El asesor responsable será asignado automáticamente según el último envío exitoso de soportes.</p>
      </DialogBody>
      <DialogFooter className="shrink-0 flex-row flex-wrap justify-end border-t border-gray-200 px-6 dark:border-gray-800">
        <Button type="button" variant="outline" size="lg" className="min-w-32" disabled={saving} onClick={onBack}>Volver</Button>
        {/* detail > 1: the second click of a double click on «Crear devolución» must not create the return. */}
        <Button type="button" size="lg" className="min-w-44" disabled={saving} aria-busy={saving} onClick={event => { if (event.detail <= 1) onConfirm(); }}>
          {saving && <Spinner aria-hidden="true" />}{saving ? "Registrando…" : "Confirmar devolución"}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
