import { useEffect, useRef, useState } from "react";
import { FilePlus2, FileSearch, MessageSquareText, Search, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MultiSelect } from "@/components/shared/multi-select";
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList } from "@/components/ui/combobox";
import { Field, FieldLabel } from "@/components/ui/field";
import { ReturnDialogShell } from "./return-dialog-shell";
import { Panel, RecordInformationCard } from "../record-information";
import { CreateReturnConfirmDialog } from "./create-return-confirm-dialog";
import { GROUP, RecordInfoGrid, SummaryBlock, ReasonBadgeList, type InfoItem } from "./return-dialog-presentation";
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
import { SourceStatusBadge } from "../../status-badges";
import { ReturnStatusBadge } from "./return-status-badge";
import { SupportSearchCard } from "../support-search-card";

const EDIT_TITLE = "text-sm font-semibold text-gray-800 dark:text-white/90";

type Props = { editId?: string; open: boolean; onOpenChange: (open: boolean) => void; onCreated: () => void };

type ReturnReasonsPickerProps = {
  reasons: ReturnReason[];
  selected: string[];
  onChange: (selected: string[]) => void;
  disabled?: boolean;
  required?: boolean;
};

/** Multiple reasons through the shared MultiSelect (search, select all, removable chips inside the field). */
export function ReturnReasonsPicker({ reasons, selected, onChange, disabled, required }: ReturnReasonsPickerProps) {
  const options = [...new Map(reasons.map(reason => [reason.id, { value: reason.id, label: reason.nombre }])).values()];
  return <MultiSelect id="return-reasons" label="Motivos de devolución" options={options} value={selected} searchable fitChips required={required}
    placeholder="Seleccione uno o más motivos" disabled={disabled}
    onChange={next => onChange([...new Set(next.map(String))])} />;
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

/** «Crear devolución»: consult the record and record reasons and observation, then confirm in a second modal. */
export function AuxiliarCreateDialog({ open, editId, onOpenChange, onCreated }: Props) {
  const toast = useToast();
  const [searching, setSearching] = useState(false);
  const [record, setRecord] = useState<ReturnLookup | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reasons, setReasons] = useState<ReturnReason[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [general, setGeneral] = useState("");
  const [reviewing, setReviewing] = useState(false);
  const createLock = useRef(false);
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
    setRecord(null); setNotFound(false); setError(null); setSelected([]); setGeneral(""); setReviewing(false);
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
      const value = await lookupReturnRecord(kind, number);
      setRecord(value);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 404) setNotFound(true);
      else setError(errorMessage(cause, "No se pudo consultar el registro."));
    } finally {
      setSearching(false);
    }
  }

  const invoiced = Boolean(record?.numero_factura?.trim()) || Boolean(record?.bloqueo && /facturad[oa]/i.test(record.bloqueo));
  const noSupports = Boolean(record && (!record.soportes.length || !record.fecha_entrega_soportes));
  const noSender = Boolean(record && !record.usuario_envia?.trim());
  const recordValid = Boolean(record && !invoiced && !noSupports && !noSender && !record.bloqueo);
  const canReview = recordValid && selected.length > 0 && Boolean(general.trim()) && general.length <= 2000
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

  async function confirm() {
    if (!record || !canReview || saving || searching || createLock.current) return;
    createLock.current = true;
    setError(null);
    setSaving(true);
    try {
      await createReturn({ tipo: record.tipo, id_registro: record.id, motivos: selected, observacion: general.trim() });
      toast.success("La devolución quedó pendiente de revisión.");
      close(false);
      onCreated();
    } catch (cause) {
      // Keep the whole draft so the auxiliar can retry without retyping anything.
      setError(errorMessage(cause, "No se pudo registrar la devolución."));
    } finally {
      createLock.current = false;
      setSaving(false);
    }
  }

  // The confirmation modal replaces the create modal, and only for a complete draft of a new return.
  const confirming = !editId && reviewing && canReview;

  const kindLabel = record?.tipo === "admision" ? "Admisión" : "Transacción";
  const info: InfoItem[] = record ? [
    ["Tipo de registro", kindLabel], ["Número de admisión o transacción", record.numero], ["Paciente", record.paciente],
    ["Documento de identificación", `${record.tipo_documento} ${record.numero_documento}`], ["Empresa / EPS", record.empresa],
    ["Número de factura", record.numero_factura ?? "Sin factura"], ["Fecha del registro", formatDateTime(record.fecha)],
    ["Fecha del último envío exitoso", formatDateTime(record.fecha_entrega_soportes)], ["Usuario que realizó el último envío", record.usuario_envia],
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

  return (
    <>
    <ReturnDialogShell open={open && !confirming} onOpenChange={close} closeDisabled={saving}
      title={editId ? "Editar devolución" : "Crear devolución"}
      description={editId ? "Modifique los motivos, la observación o el asesor asignado de la devolución" : "Consulte el registro y registre los motivos y la observación de la devolución"}
      headerIcon={editId ? undefined : <Undo2 aria-hidden="true" className="size-5" />}
      contentClassName={editId ? undefined : "w-[95vw] max-w-[95vw] max-h-[92dvh] sm:max-w-[min(95vw,1440px)]"}
      footerClassName={editId ? undefined : "border-t border-gray-200 px-6 dark:border-gray-800"}
      footer={<>
        <Button type="button" variant="outline" size="lg" className={editId ? undefined : "min-w-32"} disabled={saving} onClick={() => close(false)}>Cancelar</Button>
        {editId
          ? <Button type="button" size="lg" disabled={!canSave || searching || saving} onClick={saveEdit}>Guardar cambios</Button>
          : <Button type="button" size="lg" className="min-w-44" disabled={!canReview || searching || saving} onClick={() => { setError(null); setReviewing(true); }}><FilePlus2 aria-hidden="true" />Crear devolución</Button>}
      </>}>
          {editId && searching && <p role="status">Cargando devolución…</p>}
          {editId && error && <InlineAlert variant="error">{error}</InlineAlert>}
          {!editId && <>
            <Panel id="return-search-title" title="Consultar registro" description="Busque la admisión o transacción." icon={<Search className="size-4" />} className="shrink-0">
              <SupportSearchCard progressive className="border-0 bg-transparent p-5 sm:p-6 dark:bg-transparent" defaultKind={record?.tipo} defaultNumber={record?.numero} hasResults={Boolean(record || notFound || error || selected.length || general)} disabled={saving} searching={searching} onSearch={search} onClear={reset} />
            </Panel>
            <div aria-live="polite" className="space-y-2 empty:hidden">
              {invoiced && <InlineAlert variant="warning">Este registro ya está facturado. No es posible registrar una devolución.</InlineAlert>}
              {noSupports && <InlineAlert variant="info">El registro no tiene soportes enviados que puedan ser revisados.</InlineAlert>}
              {noSender && <InlineAlert variant="warning">No se pudo identificar al asesor responsable.</InlineAlert>}
              {record?.bloqueo && <InlineAlert variant="warning">{record.bloqueo}</InlineAlert>}
              {notFound && <InlineAlert variant="warning">No se encontró el registro indicado.</InlineAlert>}
              {error && <InlineAlert variant="error">{error}</InlineAlert>}
            </div>
            <div className="grid min-w-0 shrink-0 grid-cols-1 gap-6 lg:grid-cols-2">
              <RecordInformationCard id="return-record-title" items={info}>
                <div className="flex flex-1 flex-col items-center justify-center gap-3 px-5 py-10 text-center">
                  <span aria-hidden="true" className="flex size-12 items-center justify-center rounded-full bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400"><FileSearch className="size-6" /></span>
                  <p className="max-w-xs text-sm text-gray-500 dark:text-gray-400">Primero consulte una admisión o transacción para ver su información.</p>
                </div>
              </RecordInformationCard>
              <Panel id="return-reason-title" title="Motivo de la devolución" description="Seleccione los motivos y detalle la observación." icon={<MessageSquareText className="size-4" />}>
                <div className="flex flex-1 flex-col gap-5 p-6">
                  <ReturnReasonsPicker required reasons={reasons} selected={selected} onChange={setSelected} disabled={draftDisabled} />
                  <label className="flex min-h-0 flex-1 flex-col gap-2 text-sm font-medium text-gray-700 dark:text-gray-300">
                    <span>Observación de la devolución<span aria-hidden="true" data-required className="ms-0.5 text-red-500">*</span></span>
                    <Textarea rows={6} className="min-h-40 max-h-80 flex-1 resize-y font-normal" placeholder="Describa las observaciones y los detalles de la devolución..." disabled={draftDisabled} required aria-label="Observación de la devolución" maxLength={2000} value={general} onChange={event => setGeneral(event.target.value)} />
                  </label>
                  <div className="flex items-start justify-between gap-3 text-xs text-gray-500 dark:text-gray-400">
                    <p>Los campos marcados con <span className="text-red-500">*</span> son obligatorios.</p>
                    <p className="shrink-0" aria-live="polite">{general.length}/2000</p>
                  </div>
                </div>
              </Panel>
            </div>
          </>}
              {editId && <section aria-labelledby="return-step-2" className={GROUP}>
                <h3 id="return-step-2" className="text-sm font-semibold text-gray-800 dark:text-white/90">Información del registro</h3>
                {detail ? <RecordInfoGrid items={editInfo} columns={3} /> : <p className="text-sm text-gray-500">Primero consulte una admisión o transacción para ver su información.</p>}
                {detail?.puede_reasignar && <AdvisorSelect advisors={advisors} value={assignee} disabled={draftDisabled} onChange={setAssignee} />}
              </section>}
              {editId && <section aria-labelledby="return-step-3" className={GROUP}>
                <h3 id="return-step-3" className={EDIT_TITLE}>Motivos de devolución</h3>
                <ReturnReasonsPicker reasons={reasons} selected={selected} onChange={setSelected} disabled={draftDisabled} />
                <label className="block text-sm">Observación de la devolución
                  <Textarea rows={4} className="min-h-28 max-h-80 resize-y" disabled={draftDisabled} required aria-label="Observación de la devolución" maxLength={2000} value={general} onChange={event => setGeneral(event.target.value)} />
                </label>
                <p className="text-right text-xs text-gray-500" aria-live="polite">{general.length}/2000</p>
              </section>}
              {editId && <section aria-labelledby="return-step-4" className={GROUP}>
                <h3 id="return-step-4" className={EDIT_TITLE}>Resumen de los cambios</h3>
                {detail && <div className="space-y-4 text-sm">
                  {changes.motivos && <>
                    {addedReasons.length > 0 && <SummaryBlock label="Motivos agregados"><ReasonBadgeList names={addedReasons} /></SummaryBlock>}
                    {removedReasons.length > 0 && <SummaryBlock label="Motivos retirados"><ReasonBadgeList names={removedReasons} /></SummaryBlock>}
                  </>}
                  {changes.observacion !== undefined && <>
                    <SummaryBlock label="Observación anterior"><ExpandableText text={detail.observacion || "Sin observación"} /></SummaryBlock>
                    <SummaryBlock label="Observación nueva"><ExpandableText text={general.trim()} /></SummaryBlock>
                  </>}
                  {changes.id_asesor && <SummaryBlock label="Asesor asignado">{detail.asignado_a} → {advisors.find(a => a.id === assignee)?.nombre}</SummaryBlock>}
                  {Object.keys(changes).length === 0 && <p className="text-gray-500 dark:text-gray-400">Aún no hay cambios por guardar.</p>}
                </div>}
              </section>}
    </ReturnDialogShell>
    {!editId && <CreateReturnConfirmDialog open={open && confirming} saving={saving} error={error}
      items={[
        ["Tipo de registro", kindLabel], ["Número de admisión o transacción", record?.numero], ["Paciente", record?.paciente],
        ["Documento de identificación", `${record?.tipo_documento} ${record?.numero_documento}`],
        ["Empresa / EPS", record?.empresa], ["Número de factura", record?.numero_factura || "Sin factura"],
      ]}
      reasons={selected.map(reasonName)} observation={general.trim()}
      onBack={() => { setError(null); setReviewing(false); }} onConfirm={() => void confirm()} />}
    </>
  );
}
