import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { MultiSelect } from "@/components/shared/multi-select";
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList } from "@/components/ui/combobox";
import { Field, FieldLabel } from "@/components/ui/field";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { InlineAlert } from "@/components/shared/inline-alert";
import { useToast } from "@/components/shared/toast/use-toast";
import { ApiError } from "@/lib/http/api-error";
import { createReturn, getReturn, updateReturn, listAssignableAdvisors, listReturnReasons, lookupReturnRecord } from "../../api/returns-api";
import { formatDateTime } from "../../format-datetime";
import { type ReturnDetail, type ReturnAdvisor, type UpdateReturnInput, type ReturnLookup, type ReturnReason } from "../../return-types";
import type { RecordKind } from "../../support-types";
import { errorMessage } from "../../sync-format";
import { ExpandableText } from "@/components/shared/expandable-text";
import { ReasonBadgeList } from "./return-detail-body";
import { SourceStatusBadge } from "../../status-badges";
import { ReturnStatusBadge } from "./return-status-badge";
import { SupportSearchCard } from "../support-search-card";

const GROUP = "space-y-3 rounded-xl border border-gray-200 p-4 dark:border-gray-800";

type Props = { editId?: string; open: boolean; onOpenChange: (open: boolean) => void; onCreated: () => void };

type ReturnReasonsPickerProps = {
  reasons: ReturnReason[];
  selected: string[];
  onChange: (selected: string[]) => void;
  disabled?: boolean;
};

/** Multiple reasons through the shared MultiSelect (search, select all, removable chips inside the field). */
export function ReturnReasonsPicker({ reasons, selected, onChange, disabled }: ReturnReasonsPickerProps) {
  const options = [...new Map(reasons.map(reason => [reason.id, { value: reason.id, label: reason.nombre }])).values()];
  return <MultiSelect id="return-reasons" label="Motivos de devolución" options={options} value={selected} searchable showAllChips
    placeholder="Seleccione uno o más motivos" disabled={disabled}
    onChange={next => onChange([...new Set(next.map(String))])} />;
}

type InfoItem = [string, React.ReactNode];

/** Read-only record information shared by «Crear» and «Editar»: three columns on desktop. */
function RecordInfoGrid({ items }: { items: InfoItem[] }) {
  return <dl className="grid min-w-0 grid-cols-1 gap-x-6 gap-y-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
    {items.map(([term, value]) => <div key={term} className="min-w-0 space-y-1">
      <dt className="text-xs font-medium text-gray-500 dark:text-gray-400">{term}</dt>
      <dd className="break-words font-medium text-gray-800 dark:text-white/90">{value || "—"}</dd>
    </div>)}
  </dl>;
}

/** Labelled, full-width block of the confirmation preview (outside the three-column grid). */
function SummaryBlock({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="min-w-0 space-y-1.5 rounded-lg bg-gray-50 p-4 dark:bg-white/5"><div className="text-xs font-medium text-gray-500 dark:text-gray-400">{label}</div><div className="min-w-0 text-sm text-gray-800 dark:text-white/90">{children}</div></div>;
}

function AdvisorSelect({ advisors, value, onChange, disabled }: { advisors: ReturnAdvisor[]; value: string; onChange: (id: string) => void; disabled: boolean }) {
  const items = advisors.map(advisor => ({ value: advisor.id, label: advisor.nombre }));
  return <Field controlId="return-advisor" className="min-w-0 sm:max-w-sm"><FieldLabel>Asesor asignado</FieldLabel>
    <Combobox items={items} value={items.find(item => item.value === value) ?? null} disabled={disabled}
      isItemEqualToValue={(a, b) => a.value === b.value} itemToStringLabel={item => item.label}
      onValueChange={item => onChange(item?.value ?? "")}>
      <ComboboxInput id="return-advisor" aria-label="Asesor asignado" placeholder="Buscar asesor…" />
      <ComboboxContent>
        <ComboboxEmpty>No se encontraron asesores.</ComboboxEmpty>
        <ComboboxList>{(item: { value: string; label: string }) => <ComboboxItem key={item.value} value={item}>{item.label}</ComboboxItem>}</ComboboxList>
      </ComboboxContent>
    </Combobox>
  </Field>;
}

/** «Crear devolución»: consult the record, record general reasons and observation, confirm. */
export function AuxiliarCreateDialog({ open, editId, onOpenChange, onCreated }: Props) {
  const toast = useToast();
  const [searching, setSearching] = useState(false);
  const [record, setRecord] = useState<ReturnLookup | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reasons, setReasons] = useState<ReturnReason[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [general, setGeneral] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);

  const [detail, setDetail] = useState<ReturnDetail | null>(null);
  const [advisors, setAdvisors] = useState<ReturnAdvisor[]>([]);
  const [assignee, setAssignee] = useState("");
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    async function load() {
      setError(null);
      if (editId) { setSearching(true); setDetail(null); setRecord(null); }
      try {
        const catalog = await listReturnReasons(controller.signal);
        if (controller.signal.aborted) return;
        setReasons(catalog);
        if (!editId) return;
        const value = await getReturn(editId, controller.signal);
        if (controller.signal.aborted) return;
        setDetail(value);
        setSelected(value.motivos?.map(reason => reason.id) ?? []);
        setReasons([...catalog, ...(value.motivos ?? []).filter(reason => !catalog.some(item => item.id === reason.id)).map(reason => ({...reason, codigo:""}))]);
        setGeneral(value.observacion ?? "");
        setAssignee(value.id_asignado ?? "");
        if (value.puede_reasignar) {
          const options = await listAssignableAdvisors(controller.signal);
          if (!controller.signal.aborted) setAdvisors(options);
        }
      } catch (cause) {
        if (!controller.signal.aborted) setError(errorMessage(cause, "No se pudo cargar la devolución."));
      } finally { if (!controller.signal.aborted) setSearching(false); }
    }
    void load();
    return () => controller.abort();
  }, [open, editId]);

  function reset() {
    setRecord(null); setNotFound(false); setError(null); setSelected([]); setGeneral(""); setConfirming(false);
  }
  function close(next: boolean) {
    if (!next) reset();
    onOpenChange(next);
  }

  async function search(kind: RecordKind, number: string) {
    if (searching || saving) return;
    setSearching(true);
    reset();
    try {
      setRecord(await lookupReturnRecord(kind, number));
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 404) setNotFound(true);
      else setError(errorMessage(cause, "No se pudo consultar el registro."));
    } finally {
      setSearching(false);
    }
  }

  const missing = [
    !record && "registro consultado",
    !selected.length && "al menos un motivo",
    !general.trim() && "observación",
    !record?.usuario_envia?.trim() && "asesor responsable",
  ].filter(Boolean);
  const canReview = missing.length === 0 && !record?.bloqueo && general.length <= 2000
    && selected.every(id => reasons.some(reason => reason.id === id));
  const changes: UpdateReturnInput = {};
  if (detail) {
    const previous = detail.motivos?.map(reason => reason.id) ?? [];
    if (previous.length !== selected.length || selected.some(id => !previous.includes(id))) changes.motivos = selected;
    if (general.trim() !== (detail.observacion ?? "").trim()) changes.observacion = general.trim();
    if (detail.puede_reasignar && assignee && assignee !== detail.id_asignado) changes.id_asesor = assignee;
  }
  const canSave = Boolean(detail?.puede_editar && selected.length && general.trim() && general.length <= 2000 && Object.keys(changes).length);
  const draftDisabled = (editId ? !detail?.puede_editar || searching : !record || Boolean(record.bloqueo)) || saving;
  async function saveEdit() {
    if (!editId || !canSave || saving) return;
    setSaving(true); setError(null);
    try {
      await updateReturn(editId, changes);
      toast.success("La devolución fue actualizada correctamente.");
      close(false); onCreated();
    } catch (cause) { setError(errorMessage(cause, "No se pudo actualizar la devolución.")); }
    finally { setSaving(false); }
  }
  const reasonName = (id: string) => reasons.find((reason) => reason.id === id)?.nombre ?? "—";
  const previousIds = detail?.motivos?.map(reason => reason.id) ?? [];
  const addedReasons = selected.filter(id => !previousIds.includes(id)).map(id => reasonName(id));
  const removedReasons = (detail?.motivos ?? []).filter(reason => !selected.includes(reason.id)).map(reason => reason.nombre);

  function review() {
    if (canReview) setConfirming(true);
  }

  async function confirm() {
    if (!record || !canReview || saving) return;
    setSaving(true);
    try {
      await createReturn({ tipo: record.tipo, id_registro: record.id, motivos: selected, observacion: general.trim() });
      toast.success("La devolución fue registrada correctamente y se notificó al asesor.");
      close(false);
      onCreated();
    } catch (cause) {
      // Keep the whole draft so the auxiliar can retry without retyping anything.
      setConfirming(false);
      setError(errorMessage(cause, "No se pudo registrar la devolución."));
    } finally {
      setSaving(false);
    }
  }

  const kindLabel = record?.tipo === "admision" ? "Admisión" : "Transacción";
  const info: InfoItem[] = record ? [
    ["Tipo de registro", kindLabel], ["Número de admisión o transacción", record.numero], ["Paciente", record.paciente],
    ["Documento de identificación", `${record.tipo_documento} ${record.numero_documento}`], ["Empresa / EPS", record.empresa],
    ["Número de factura", record.numero_factura ?? "Sin factura"], ["Fecha del registro", formatDateTime(record.fecha)],
    ["Asesor que realizó el envío", record.usuario_envia], ["Último envío exitoso", formatDateTime(record.fecha_entrega_soportes)],
    ...(record.estado_origen ? [["Estado de origen", <SourceStatusBadge key="origin" value={record.estado_origen} />] as InfoItem] : []),
  ] : [];
  const editInfo: InfoItem[] = detail ? [
    ["Tipo de registro", detail.tipo_registro === "ADMISION" ? "Admisión" : "Transacción"], ["Número de admisión o transacción", detail.numero],
    ["Paciente", detail.paciente], ["Documento de identificación", detail.numero_documento], ["Empresa / EPS", detail.empresa],
    ["Número de factura", detail.numero_factura ?? "Sin factura"], ["Fecha de creación", formatDateTime(detail.fecha_creacion)],
    ["Usuario que creó la devolución", detail.creada_por], ["Asesor asignado", detail.asignado_a],
    ...(detail.estado_origen ? [["Estado de origen", <SourceStatusBadge key="origin" value={detail.estado_origen} />] as InfoItem] : []),
    ["Estado de la devolución", <ReturnStatusBadge key="status" status={detail.estado} />],
  ] : [];

  const showConfirmation = confirming && Boolean(record);
  return (
    <>
    {/* One navigation state: the form closes while the confirmation is open, and keeps its state in memory. */}
    <Dialog open={open && !showConfirmation} onOpenChange={next => { if (!saving) close(next); }}>
      <DialogContent className="flex max-h-[90dvh] flex-col overflow-hidden sm:max-w-3xl lg:max-w-5xl">
        <DialogHeader className="shrink-0">
          <DialogTitle>{editId ? "Editar devolución" : "Crear devolución"}</DialogTitle>
          <DialogDescription>{editId ? "Modifique los motivos, la observación o el asesor asignado de la devolución" : "Consulte el registro y registre los motivos y la observación de la devolución"}</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 min-w-0 flex-1 space-y-4 overflow-x-hidden overflow-y-auto pe-1">
          {editId && searching && <p role="status">Cargando devolución…</p>}
          {editId && error && <InlineAlert variant="error">{error}</InlineAlert>}
          {!editId && <section aria-labelledby="return-step-1" className={GROUP}>
            <h3 id="return-step-1" className="text-sm font-semibold text-gray-800 dark:text-white/90">Consultar registro</h3>
            <SupportSearchCard progressive hasResults={Boolean(record || notFound || error || selected.length || general)} disabled={saving} searching={searching} onSearch={search} onClear={reset} />
            {notFound && <InlineAlert variant="warning">No se encontró el registro indicado.</InlineAlert>}
            {error && <InlineAlert variant="error">{error}</InlineAlert>}
          </section>}
              <section aria-labelledby="return-step-2" className={GROUP}>
                <h3 id="return-step-2" className="text-sm font-semibold text-gray-800 dark:text-white/90">Información del registro</h3>
                {(editId ? detail : record) ? <RecordInfoGrid items={editId ? editInfo : info} /> : <p className="text-sm text-gray-500">Primero consulte una admisión o transacción para ver su información.</p>}
                {editId && detail && (detail.puede_reasignar
                  ? <AdvisorSelect advisors={advisors} value={assignee} disabled={draftDisabled} onChange={setAssignee} />
                  : null)}
                {record?.bloqueo && <InlineAlert variant="warning">{record.bloqueo}</InlineAlert>}
              </section>
              <section aria-labelledby="return-step-3" className={GROUP}>
                <h3 id="return-step-3" className="text-sm font-semibold">Motivos de devolución</h3>
                {!editId && !record && <p className="text-sm text-gray-500 dark:text-gray-400">Consulte un registro para registrar los motivos y la observación.</p>}
                <ReturnReasonsPicker reasons={reasons} selected={selected} onChange={setSelected} disabled={draftDisabled} />
                <label className="block text-sm">Observación de la devolución
                  <Textarea disabled={draftDisabled} required aria-label="Observación de la devolución" maxLength={2000} value={general} onChange={event => setGeneral(event.target.value)} />
                </label>
                <p className="text-right text-xs text-gray-500" aria-live="polite">{general.length}/2000</p>
              </section>
              <section aria-labelledby="return-step-4" className={GROUP}>
                <h3 id="return-step-4" className="text-sm font-semibold">{editId ? "Resumen de los cambios" : "Confirmación de la devolución"}</h3>
                {editId && detail && <div className="space-y-4 text-sm">
                  {changes.motivos && <>
                    {addedReasons.length > 0 && <SummaryBlock label="Motivos agregados"><ReasonBadgeList names={addedReasons} /></SummaryBlock>}
                    {removedReasons.length > 0 && <SummaryBlock label="Motivos retirados"><ReasonBadgeList names={removedReasons} tone="neutral" /></SummaryBlock>}
                  </>}
                  {changes.observacion !== undefined && <>
                    <SummaryBlock label="Observación anterior"><ExpandableText text={detail.observacion || "Sin observación"} /></SummaryBlock>
                    <SummaryBlock label="Observación nueva"><ExpandableText text={general.trim()} /></SummaryBlock>
                  </>}
                  {changes.id_asesor && <SummaryBlock label="Asesor asignado">{detail.asignado_a} → {advisors.find(a => a.id === assignee)?.nombre}</SummaryBlock>}
                  {Object.keys(changes).length === 0 && <p className="text-gray-500 dark:text-gray-400">Aún no hay cambios por guardar.</p>}
                </div>}
                {!editId && <>
                <RecordInfoGrid items={[
                  ["Tipo de registro", record ? kindLabel : "—"], ["Número de admisión o transacción", record?.numero ?? "—"],
                  ["Paciente", record?.paciente ?? "—"], ["Asesor asignado", record?.usuario_envia ?? "—"],
                ]} />
                <SummaryBlock label="Motivos seleccionados">{selected.length ? <ReasonBadgeList names={selected.map(reasonName)} /> : "—"}</SummaryBlock>
                <SummaryBlock label="Observación de la devolución">{general.trim() ? <ExpandableText text={general.trim()} /> : "—"}</SummaryBlock>
                {missing.length > 0 && <InlineAlert variant="info">Falta: {missing.join(", ")}.</InlineAlert>}
                </>}
              </section>
        </div>
        <DialogFooter className="shrink-0">
          <Button type="button" variant="outline" size="lg" disabled={saving} onClick={() => close(false)}>Cancelar</Button>
          <Button type="button" size="lg" disabled={(editId ? !canSave : !canReview) || searching || saving} onClick={editId ? saveEdit : review}>{editId ? "Guardar cambios" : "Crear devolución"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog open={open && showConfirmation} onOpenChange={next => { if (!next && !saving) setConfirming(false); }}>
      <DialogContent className="flex max-h-[90dvh] flex-col overflow-hidden sm:max-w-2xl">
        <DialogHeader className="shrink-0">
          <DialogTitle>Confirmar devolución</DialogTitle>
          <DialogDescription>Revise la información antes de registrar la devolución. Se notificará al asesor asignado.</DialogDescription>
        </DialogHeader>
        <div aria-label="Resumen de la devolución" className="min-h-0 min-w-0 flex-1 space-y-4 overflow-x-hidden overflow-y-auto pe-1">
          <section aria-label="Información del registro" className={GROUP}>
            <h3 className="text-sm font-semibold text-gray-800 dark:text-white/90">Información del registro</h3>
            <RecordInfoGrid items={[
              ["Tipo de registro", kindLabel], ["Número de admisión o transacción", record?.numero],
              ["Paciente", record?.paciente], ["Asesor asignado", record?.usuario_envia],
              ["Estado de origen", record?.estado_origen ? <SourceStatusBadge value={record.estado_origen} /> : "—"],
            ]} />
          </section>
          <SummaryBlock label="Motivos de devolución"><ReasonBadgeList names={selected.map(reasonName)} /></SummaryBlock>
          <SummaryBlock label="Observación de la devolución"><ExpandableText text={general.trim()} /></SummaryBlock>
        </div>
        <DialogFooter className="shrink-0">
          <Button type="button" variant="outline" size="lg" disabled={saving} onClick={() => setConfirming(false)}>Cancelar</Button>
          <Button type="button" size="lg" disabled={saving} onClick={confirm}>{saving ? "Registrando…" : "Crear devolución"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </>
  );
}
