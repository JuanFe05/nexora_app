import { useCanSeeCreator } from "../../use-can-see-creator";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { InlineAlert } from "@/components/shared/inline-alert";
import { ReturnActionConfirmDialog } from "./return-action-confirm-dialog";
import { FileText, Pencil, Check, Ban, UserRound, CalendarDays } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/shared/toast/use-toast";
import { useAuth } from "@/features/auth/use-auth";
import { PERMISSIONS } from "@/features/auth/permissions";
import { approve, cancel, editReview, listReturnReasons } from "../../api/returns-api";
import type { ReturnReason } from "../../return-types";
import { errorMessage } from "../../sync-format";
import { formatDateTime } from "../../format-datetime";
import { SourceStatusBadge } from "../../status-badges";
import { useReturnDetail } from "./use-return-detail";
import { ReturnReasonsPicker } from "./auxiliar-create-dialog";
import { ReturnDialogShell } from "./return-dialog-shell";
import { RecordInfoGrid, ReturnDialogSection as Section } from "./return-dialog-presentation";


const actions = { edit: "Guardar cambios", approve: "Aprobar devolución", cancel: "Cancelar devolución" };
type Action = keyof typeof actions;

export function PreauditReviewDialog({ id, onClose, onChanged, readOnly = false }: { readOnly?: boolean; id: string | null; onClose: () => void; onChanged: () => void }) {
  const { detail, error, loading, reload } = useReturnDetail(id);
  const canSeeCreator = useCanSeeCreator();
  const { hasPermission } = useAuth();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [reasons, setReasons] = useState<ReturnReason[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [observation, setObservation] = useState("");
  const [note, setNote] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);
  const [reviewVisible, setReviewVisible] = useState(true);
  const lock = useRef(false);
  useEffect(() => { setEditing(false); setNote(""); setActionError(null); setConfirmation(null); setReviewVisible(true); }, [id]);
  const canReview = Boolean(detail?.puede_revisar && !detail.bloqueada_para_creador && !detail.es_propia && !readOnly && detail.estado_revision === "PENDIENTE_REVISION");
  const allowed = (action: Action) => canReview && hasPermission({ edit: PERMISSIONS.facturacionDevolucionesEditar, approve: PERMISSIONS.facturacionDevolucionesAprobar, cancel: PERMISSIONS.facturacionDevolucionesCancelar }[action]);
  const visibleAction = (action: Action) => allowed(action) || Boolean(detail?.es_propia && detail.estado_revision === "PENDIENTE_REVISION" && hasPermission({ edit: PERMISSIONS.facturacionDevolucionesEditar, approve: PERMISSIONS.facturacionDevolucionesAprobar, cancel: PERMISSIONS.facturacionDevolucionesCancelar }[action]));
  const previous = detail?.motivos?.map(r => r.id) ?? [];
  const dirty = observation.trim() !== (detail?.observacion ?? "").trim() || picked.length !== previous.length || picked.some(value => !previous.includes(value));
  async function beginEdit() {
    if (!detail || !allowed("edit")) return;
    try { setReasons(await listReturnReasons()); setPicked(detail.motivos?.map(r => r.id) ?? []); setObservation(detail.observacion ?? ""); setEditing(true); }
    catch (cause) { setActionError(errorMessage(cause, "No se pudieron cargar los motivos.")); }
  }
  function discard() { setEditing(false); setPicked(previous); setObservation(detail?.observacion ?? ""); setActionError(null); }
  function request(action: Action) {
    setActionError(null);
    setNote("");
    setConfirmation(action);
    setReviewVisible(false);
  }
  async function confirm() {
    if (!detail || !confirmation || !allowed(confirmation) || lock.current) return;
    if (confirmation === "cancel" && (!note.trim() || note.length > 2000)) return;
    lock.current = true; setBusy(true); setActionError(null);
    const action = confirmation;
    try {
      if (action === "approve") {
        await approve(detail.id);
        // Approval finishes here: close both modals, no detail reopening.
        setConfirmation(null); setReviewVisible(false); setEditing(false); setNote("");
        toast.success("La devolución fue aprobada correctamente.");
        onChanged();
        onClose();
        return;
      }
      if (action === "cancel") await cancel(detail.id, { observacion: note.trim() });
      else await editReview(detail.id, { motivos: picked, observacion: observation.trim() });
      setConfirmation(null); setReviewVisible(true); setEditing(false); setNote(""); toast.success("La devolución fue actualizada correctamente."); onChanged(); await reload();
    } catch (cause) { setConfirmation(null); setReviewVisible(true); setActionError(errorMessage(cause, "No se pudo completar la acción.")); }
    finally { lock.current = false; setBusy(false); }
  }
  return <><ReturnDialogShell open={Boolean(id) && reviewVisible} onOpenChange={open => { if (!open) onClose(); }} closeDisabled={busy}
    title="Revisar devolución" description="Consulta y gestión de la devolución" headerIcon={<FileText aria-hidden="true" />}
    footer={editing ? <div className="flex min-w-0 flex-wrap justify-end gap-3">
      <Button size="lg" variant="outline" disabled={busy} onClick={discard}>Cancelar edición</Button>
      <Button size="lg" disabled={busy || !dirty || !picked.length || !observation.trim() || observation.length > 2000} onClick={() => request("edit")}>Guardar cambios</Button>
    </div> : <div className="flex min-w-0 flex-wrap justify-end gap-3">
      {visibleAction("edit") && <Button size="lg" variant="outline" disabled={busy || !allowed("edit")} onClick={beginEdit}><Pencil aria-hidden="true" />Editar</Button>}
      {(["approve", "cancel"] as const).map(a => visibleAction(a) && <Button key={a} size="lg" variant={a === "cancel" ? "destructive" : "default"} disabled={busy || !allowed(a)} onClick={() => request(a)}>{a === "approve" ? <Check aria-hidden="true" /> : <Ban aria-hidden="true" />}{actions[a]}</Button>)}
    </div>}>
    {loading && <p>Cargando…</p>}{error && <InlineAlert variant="error">{error}</InlineAlert>}
    {detail && <>
      {detail.es_propia && <InlineAlert variant="info">No puedes gestionar una devolución que creaste</InlineAlert>}
      {detail.bloqueada_para_creador && <InlineAlert variant="info">La devolución quedó bloqueada: la revisión corresponde a otro auxiliar.</InlineAlert>}
      <Section title="Información del registro"><RecordInfoGrid items={[
        ["Tipo de registro", detail.tipo_registro === "ADMISION" ? "Admisión" : "Transacción"],
        ["Documento de identificación", detail.numero_documento],
        ["Estado de origen", detail.estado_origen ? <SourceStatusBadge value={detail.estado_origen} /> : null],
        ["Número de admisión o transacción", detail.numero], ["Empresa / EPS", detail.empresa],
        ["Fecha del registro", formatDateTime(detail.fecha_creacion)], ["Paciente", detail.paciente],
        ["Número de factura", detail.numero_factura ?? "Sin factura"], ["Asesor asignado", detail.asignado_a],
      ]} /></Section>
      <div className={`grid min-w-0 grid-cols-1 gap-4${canSeeCreator ? " md:grid-cols-2" : ""}`}>
        {canSeeCreator && <Section title="Información del creador">
          <div className="flex items-start gap-2"><UserRound aria-hidden="true" className="size-4 text-gray-400" /><div><p className="text-xs text-gray-500">Usuario que realizó la devolución</p><p className="font-medium">{detail.creada_por || "—"}</p></div></div>
          <div className="flex items-start gap-2"><CalendarDays aria-hidden="true" className="size-4 text-gray-400" /><div><p className="text-xs text-gray-500">Fecha de creación</p><p className="font-medium">{formatDateTime(detail.fecha_creacion)}</p></div></div>
        </Section>}
        <Section title="Motivos de devolución">{editing ? <ReturnReasonsPicker reasons={reasons} selected={picked} onChange={setPicked} disabled={busy} /> : <div className="flex flex-wrap gap-2">{(detail.motivos ?? []).map(reason => <Badge key={reason.id} variant="warning" className="max-w-full whitespace-normal break-words">{reason.nombre}</Badge>)}</div>}</Section>
      </div>
      <Section title="Observaciones del registro">{editing ? <Textarea rows={4} className="min-h-28 max-h-80 resize-y" aria-label="Observación de la devolución" maxLength={2000} value={observation} disabled={busy} onChange={e => setObservation(e.target.value)} /> : <p className="rounded-lg bg-gray-50 p-4 text-sm leading-relaxed whitespace-pre-wrap break-words dark:bg-white/5">{detail.observacion || "Sin observaciones"}</p>}</Section>
    </>}{actionError && <div className="min-w-0 break-words"><InlineAlert variant="error">{actionError}</InlineAlert></div>}
  </ReturnDialogShell><ReturnActionConfirmDialog open={confirmation !== null} onOpenChange={open => { if (!open && !busy) { setConfirmation(null); setReviewVisible(true); } }} title={confirmation ? actions[confirmation] : "Confirmar"} description="Confirme la operación. Los cambios quedarán registrados en la auditoría." variant={confirmation === "cancel" ? "danger" : "default"} requireNote={confirmation === "cancel"} note={note} onNoteChange={setNote} onConfirm={() => void confirm()} pending={busy} pendingLabel="Guardando…" /></>;
}
