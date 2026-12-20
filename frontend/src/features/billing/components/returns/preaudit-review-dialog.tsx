import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { InlineAlert } from "@/components/shared/inline-alert";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { useToast } from "@/components/shared/toast/use-toast";
import { useAuth } from "@/features/auth/use-auth";
import { PERMISSIONS } from "@/features/auth/permissions";
import { approve, cancel, editReview, rejectNoProcede, listReturnReasons } from "../../api/returns-api";
import type { ReturnReason } from "../../return-types";
import { errorMessage } from "../../sync-format";
import { formatDateTime } from "../../format-datetime";
import { SourceStatusBadge } from "../../status-badges";
import { useReturnDetail } from "./use-return-detail";
import { ReturnReasonsPicker } from "./auxiliar-create-dialog";
import { ReturnDialogShell } from "./return-dialog-shell";
import { RecordInfoGrid, ReasonBadgeList, ReturnDialogSection as Section } from "./return-dialog-presentation";
import { ReturnReviewBadge } from "./return-status-badge";

const actions = { edit: "Guardar cambios", approve: "Aprobar devolución", reject: "No procede", cancel: "Cancelar" };
type Action = keyof typeof actions;

export function PreauditReviewDialog({ id, onClose, onChanged, readOnly = false }: { readOnly?: boolean; id: string | null; onClose: () => void; onChanged: () => void }) {
  const { detail, error, loading, reload } = useReturnDetail(id);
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
  const lock = useRef(false);
  useEffect(() => { setEditing(false); setNote(""); setActionError(null); setConfirmation(null); }, [id]);
  const canReview = Boolean(detail?.puede_revisar && !detail.bloqueada_para_creador && !detail.es_propia && !readOnly && detail.estado_revision === "PENDIENTE_REVISION");
  const allowed = (action: Action) => canReview && hasPermission({ edit: PERMISSIONS.facturacionDevolucionesEditar, approve: PERMISSIONS.facturacionDevolucionesAprobar, reject: PERMISSIONS.facturacionDevolucionesRechazar, cancel: PERMISSIONS.facturacionDevolucionesCancelar }[action]);
  const visibleAction = (action: Action) => allowed(action) || Boolean(detail?.es_propia && detail.estado_revision === "PENDIENTE_REVISION" && hasPermission({ edit: PERMISSIONS.facturacionDevolucionesEditar, approve: PERMISSIONS.facturacionDevolucionesAprobar, reject: PERMISSIONS.facturacionDevolucionesRechazar, cancel: PERMISSIONS.facturacionDevolucionesCancelar }[action]));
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
    if ((action === "reject" || action === "cancel") && !note.trim()) { setActionError("Las observaciones son obligatorias."); return; }
    setConfirmation(action);
  }
  async function confirm() {
    if (!detail || !confirmation || !allowed(confirmation) || lock.current) return;
    lock.current = true; setBusy(true); setActionError(null);
    try {
      if (confirmation === "approve") await approve(detail.id);
      else if (confirmation === "reject") await rejectNoProcede(detail.id, { observacion: note.trim() });
      else if (confirmation === "cancel") await cancel(detail.id, { observacion: note.trim() });
      else await editReview(detail.id, { motivos: picked, observacion: observation.trim() });
      setConfirmation(null); setEditing(false); setNote(""); toast.success("La devolución fue actualizada correctamente."); onChanged(); await reload();
    } catch (cause) { setConfirmation(null); setActionError(errorMessage(cause, "No se pudo completar la acción.")); }
    finally { lock.current = false; setBusy(false); }
  }
  return <><ReturnDialogShell open={Boolean(id)} onOpenChange={open => { if (!open) onClose(); }} closeDisabled={busy}
    title="Revisar devolución" description="Consulta y decisión de preauditoría"
    footer={editing ? <div className="flex min-w-0 flex-wrap justify-end gap-3">
      <Button size="lg" variant="outline" disabled={busy} onClick={discard}>Cancelar edición</Button>
      <Button size="lg" disabled={busy || !dirty || !picked.length || !observation.trim()} onClick={() => request("edit")}>Guardar cambios</Button>
    </div> : <Button size="lg" variant="outline" disabled={busy} onClick={onClose}>Cerrar</Button>}>
    {loading && <p>Cargando…</p>}{error && <InlineAlert variant="error">{error}</InlineAlert>}
    {detail && <>
      {detail.es_propia && <InlineAlert variant="info">No puedes gestionar una devolución que creaste</InlineAlert>}
      {detail.bloqueada_para_creador && <InlineAlert variant="info">La devolución quedó bloqueada: la revisión corresponde a otro auxiliar.</InlineAlert>}
      <Section title="Información del registro"><RecordInfoGrid items={[
        ["Tipo de registro", detail.tipo_registro === "ADMISION" ? "Admisión" : "Transacción"],
        ["Número de admisión o transacción", detail.numero], ["Paciente", detail.paciente],
        ["Documento de identificación", detail.numero_documento], ["Empresa / EPS", detail.empresa],
        ["Número de factura", detail.numero_factura ?? "Sin factura"], ["Fecha del registro", formatDateTime(detail.fecha_creacion)],
        ["Usuario que realizó la devolución", detail.creada_por], ["Asesor asignado", detail.asignado_a],
        ["Estado de origen", detail.estado_origen ? <SourceStatusBadge value={detail.estado_origen} /> : null],
      ]} /></Section>
      <Section title="Motivos de devolución">{editing ? <ReturnReasonsPicker reasons={reasons} selected={picked} onChange={setPicked} disabled={busy} /> : <ReasonBadgeList names={(detail.motivos ?? []).map(reason => reason.nombre)} />}</Section>
      <Section title="Observaciones del registro">{editing ? <Textarea rows={4} className="min-h-28 max-h-80 resize-y" aria-label="Observación de la devolución" maxLength={2000} value={observation} disabled={busy} onChange={e => setObservation(e.target.value)} /> : <p className="whitespace-pre-wrap break-words">{detail.observacion || "Sin observaciones"}</p>}</Section>
      <Section title="Información del creador"><p>{detail.creada_por || "—"}</p><p>{formatDateTime(detail.fecha_creacion)}</p></Section>
      <Section title="Decisión de preauditoría"><ReturnReviewBadge status={detail.estado_revision} />
        <label className="block text-sm">Observaciones de la decisión<Textarea rows={4} className="min-h-28 max-h-80 resize-y" aria-label="Observaciones de la decisión" value={canReview ? note : detail.observacion_decision ?? ""} maxLength={2000} readOnly={!canReview} disabled={busy} onChange={e => setNote(e.target.value)} /></label>
        {detail.fecha_decision && <p>{formatDateTime(detail.fecha_decision)}</p>}
        {!editing && <div className="flex min-w-0 flex-wrap items-center gap-3">
          {visibleAction("edit") && <Button size="lg" variant="ghost" disabled={busy || !allowed("edit")} onClick={beginEdit}>Editar</Button>}
          {(["approve", "reject", "cancel"] as const).map(a => visibleAction(a) && <Button key={a} size="lg" variant={a === "cancel" ? "outline" : a === "reject" ? "ghost" : "default"} className={a === "reject" ? "text-error-600 hover:bg-error-50 hover:text-error-700 dark:text-error-400 dark:hover:bg-error-500/15" : undefined} disabled={busy || !allowed(a)} onClick={() => request(a)}>{actions[a]}</Button>)}
        </div>}
      </Section>
    </>}{actionError && <div className="min-w-0 break-words"><InlineAlert variant="error">{actionError}</InlineAlert></div>}
  </ReturnDialogShell><ConfirmDialog open={confirmation !== null} onOpenChange={open => { if (!open && !busy) setConfirmation(null); }} title={confirmation ? actions[confirmation] : "Confirmar"} description="Confirme la operación. Los cambios quedarán registrados en la auditoría." variant={confirmation === "reject" || confirmation === "cancel" ? "danger" : "default"} onConfirm={() => void confirm()} pending={busy} pendingLabel="Guardando…" /></>;
}
