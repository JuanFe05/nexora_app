import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { InlineAlert } from "@/components/shared/inline-alert";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { useToast } from "@/components/shared/toast/use-toast";
import { useAuth } from "@/features/auth/use-auth";
import { PERMISSIONS } from "@/features/auth/permissions";
import { downloadReturnOriginalFile, downloadReturnFolderFile, approve, cancel, editReview, rejectNoProcede, listReturnReasons } from "../../api/returns-api";
import type { ReturnReason } from "../../return-types";
import { errorMessage } from "../../sync-format";
import { formatDateTime } from "../../format-datetime";
import { useReturnDetail } from "./use-return-detail";
import { ReturnReasonsPicker } from "./auxiliar-create-dialog";
import { RecordInformation, ReasonBadges } from "./return-detail-body";
import { ReturnReviewBadge } from "./return-status-badge";

const actions = { edit: "Guardar cambios", approve: "Aprobar devolución", reject: "No procede", cancel: "Cancelar" };
type Action = keyof typeof actions;
function Section({ title, children }: { title: string; children: ReactNode }) { return <section className="space-y-3 rounded-xl border p-4"><h3 className="font-semibold">{title}</h3>{children}</section>; }

export function PreauditReviewDialog({ id, onClose, onChanged }: { id: string | null; onClose: () => void; onChanged: () => void }) {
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
  const canReview = Boolean(detail?.puede_revisar && !detail.bloqueada_para_creador && detail.estado_revision === "PENDIENTE_REVISION");
  const allowed = (action: Action) => canReview && hasPermission({ edit: PERMISSIONS.facturacionDevolucionesEditar, approve: PERMISSIONS.facturacionDevolucionesAprobar, reject: PERMISSIONS.facturacionDevolucionesRechazar, cancel: PERMISSIONS.facturacionDevolucionesCancelar }[action]);
  async function openDocument(name: string, supportId?: string) {
    if (!detail || detail.almacenamiento_disponible !== true) return;
    try {
      const blob = supportId
        ? await downloadReturnOriginalFile(detail.id, supportId)
        : await downloadReturnFolderFile(detail.id, name);
      const url = URL.createObjectURL(blob);
      window.open(url, "_blank", "noopener");
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (cause) { setActionError(errorMessage(cause, "No se pudo abrir el archivo.")); }
  }
  async function beginEdit() {
    if (!detail || !allowed("edit")) return;
    try { setReasons(await listReturnReasons()); setPicked(detail.motivos?.map(r => r.id) ?? []); setObservation(detail.observacion ?? ""); setEditing(true); }
    catch (cause) { setActionError(errorMessage(cause, "No se pudieron cargar los motivos.")); }
  }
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
  return <><Dialog open={Boolean(id)} onOpenChange={open => { if (!open && !busy) onClose(); }}><DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
    <DialogHeader><DialogTitle>Revisar devolución</DialogTitle><DialogDescription>Consulta y decisión de preauditoría</DialogDescription></DialogHeader>
    {loading && <p>Cargando…</p>}{error && <InlineAlert variant="error">{error}</InlineAlert>}
    {detail && <>
      {detail.bloqueada_para_creador && <InlineAlert variant="info">La devolución quedó bloqueada: la revisión corresponde a otro auxiliar.</InlineAlert>}
      <Section title="1 Información de la admisión o transacción"><RecordInformation detail={detail} /></Section>
      {detail.almacenamiento_disponible === false && <InlineAlert variant="error">No fue posible consultar el almacenamiento. Verifica su disponibilidad.</InlineAlert>}
      <Section title="2 Soportes originales enviados">{detail.soportes_originales?.length ? <ul>{detail.soportes_originales.map(s => {
        const moved = s.ubicacion_actual?.includes("/Devoluciones/");
        return <li key={s.id}>{s.nombre_archivo} {detail.almacenamiento_disponible === true && s.disponible ? <>{moved && <span>Movido a Devoluciones/{s.ubicacion_actual?.split("/").at(-1)}</span>}<Button variant="link" onClick={() => void openDocument(s.ubicacion_actual?.split("/").at(-1) ?? s.nombre_archivo, moved ? undefined : s.id)}>Ver</Button></> : <span>No disponible en el almacenamiento</span>}</li>;
      })}</ul> : <p>No hay soportes originales disponibles.</p>}</Section>
      <Section title="3 Documentos ubicados en la carpeta Devoluciones">{detail.documentos_devoluciones?.length ? <ul>{detail.documentos_devoluciones.map(d => <li key={d.nombre}>{d.nombre}{detail.almacenamiento_disponible === true && <Button variant="link" onClick={() => void openDocument(d.nombre)}>Ver</Button>}</li>)}</ul> : <p>Aún no hay documentos en la carpeta Devoluciones.</p>}</Section>
      <Section title="4 Motivos registrados">{editing ? <ReturnReasonsPicker reasons={reasons} selected={picked} onChange={setPicked} disabled={busy} /> : <ReasonBadges detail={detail} />}</Section>
      <Section title="5 Observaciones">{editing ? <Textarea aria-label="Observación de la devolución" maxLength={2000} value={observation} disabled={busy} onChange={e => setObservation(e.target.value)} /> : <p>{detail.observacion || "Sin observaciones"}</p>}</Section>
      <Section title="6 Información del creador"><p>{detail.creada_por || "—"}</p><p>{formatDateTime(detail.fecha_creacion)}</p></Section>
      <Section title="7 Decisión de preauditoría"><ReturnReviewBadge status={detail.estado_revision} /><p>{detail.observacion_decision}</p>{detail.fecha_decision && <p>{formatDateTime(detail.fecha_decision)}</p>}
        {(allowed("reject") || allowed("cancel")) && <label>Observaciones de la decisión<Textarea aria-label="Observaciones de la decisión" value={note} maxLength={2000} disabled={busy} onChange={e => setNote(e.target.value)} /></label>}
        <div className="flex flex-wrap gap-3">{allowed("edit") && (editing ? <><Button disabled={busy || !picked.length || !observation.trim()} onClick={() => request("edit")}>Guardar cambios</Button><Button disabled={busy} onClick={() => setEditing(false)}>Descartar cambios</Button></> : <Button disabled={busy} onClick={beginEdit}>Editar</Button>)}
        {!editing && (["approve", "reject", "cancel"] as const).map(a => allowed(a) && <Button key={a} disabled={busy} onClick={() => request(a)}>{actions[a]}</Button>)}</div>
      </Section>
    </>}{actionError && <InlineAlert variant="error">{actionError}</InlineAlert>}
  </DialogContent></Dialog><ConfirmDialog open={confirmation !== null} onOpenChange={open => { if (!open && !busy) setConfirmation(null); }} title={confirmation ? actions[confirmation] : "Confirmar"} description="Confirme la operación. Los cambios quedarán registrados en la auditoría." onConfirm={() => void confirm()} pending={busy} pendingLabel="Guardando…" /></>;
}
