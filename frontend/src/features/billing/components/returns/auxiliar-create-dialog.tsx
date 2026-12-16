import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { InlineAlert } from "@/components/shared/inline-alert";
import { useToast } from "@/components/shared/toast/use-toast";
import { ApiError } from "@/lib/http/api-error";
import { createReturn, listReturnReasons, lookupReturnRecord } from "../../api/returns-api";
import { formatDateTime } from "../../format-datetime";
import type { NewReturnDocument, ReturnLookup, ReturnReason } from "../../return-types";
import type { RecordKind, SupportTypeCode } from "../../support-types";
import { errorMessage } from "../../sync-format";
import { SupportSearchCard } from "../support-search-card";
import { supportLabel } from "./return-detail-body";

/** `target` is a stored support id, or `missing:<CODE>` for a required support that was never sent. */
type Draft = { target: string; selected: boolean; reasonId: string; observation: string };
const NONE = "__none__";
const MISSING = "missing:";

type Props = { open: boolean; onOpenChange: (open: boolean) => void; onCreated: () => void };

/** «Crear devolución»: consult the record, pick the supports to return, justify each, confirm. */
export function AuxiliarCreateDialog({ open, onOpenChange, onCreated }: Props) {
  const toast = useToast();
  const [searching, setSearching] = useState(false);
  const [record, setRecord] = useState<ReturnLookup | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reasons, setReasons] = useState<ReturnReason[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [general, setGeneral] = useState("");
  const [generalReason, setGeneralReason] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [attempted, setAttempted] = useState(false);

  useEffect(() => {
    if (!open) return;
    listReturnReasons().then(setReasons).catch(() => setReasons([]));
  }, [open]);

  function reset() {
    setRecord(null); setNotFound(false); setError(null); setDrafts({}); setGeneral(""); setGeneralReason(""); setConfirming(false); setAttempted(false);
  }
  function close(next: boolean) {
    if (!next) reset();
    onOpenChange(next);
  }

  async function search(kind: RecordKind, number: string) {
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

  const draft = (target: string): Draft => drafts[target] ?? { target, selected: false, reasonId: "", observation: "" };
  const patch = (target: string, changes: Partial<Draft>) => setDrafts((current) => ({ ...current, [target]: { ...draft(target), ...changes } }));
  const selected = Object.values(drafts).filter((entry) => entry.selected);
  const missingObservation = selected.some((entry) => !entry.observation.trim());
  const canReview = Boolean(record) && !record?.bloqueo && selected.length > 0 && !missingObservation && general.trim().length > 0;
  const reasonName = (id: string) => reasons.find((reason) => reason.id === id)?.nombre ?? "—";
  const typeOf = (target: string) => (target.startsWith(MISSING) ? target.slice(MISSING.length) : record?.soportes.find((support) => support.id === target)?.tipo_soporte);

  function review() {
    setAttempted(true);
    if (canReview) setConfirming(true);
  }

  async function confirm() {
    if (!record || saving) return;
    setSaving(true);
    const documentos: NewReturnDocument[] = selected.map((entry) => ({
      ...(entry.target.startsWith(MISSING) ? { tipo_soporte: entry.target.slice(MISSING.length) as SupportTypeCode } : { id_soporte: entry.target }),
      id_motivo: entry.reasonId || undefined,
      observacion: entry.observation.trim(),
    }));
    try {
      await createReturn({ tipo: record.tipo, id_registro: record.id, motivo_general: general.trim(), id_motivo: generalReason || undefined, documentos });
      toast.success("La devolución fue registrada correctamente y se notificó al asesor.");
      close(false);
      onCreated();
    } catch (cause) {
      setConfirming(false);
      setError(errorMessage(cause, "No se pudo registrar la devolución."));
    } finally {
      setSaving(false);
    }
  }

  const reasonItems = [{ value: NONE, label: "Sin motivo del catálogo" }, ...reasons.map((reason) => ({ value: reason.id, label: reason.nombre }))];
  const reasonSelect = (label: string, value: string, onChange: (value: string) => void) => (
    <Select value={value || NONE} items={reasonItems} onValueChange={(next) => onChange(!next || next === NONE ? "" : next)}>
      <SelectTrigger aria-label={label} className="h-10 w-full"><SelectValue /></SelectTrigger>
      <SelectContent>{reasonItems.map((entry) => <SelectItem key={entry.value} value={entry.value}>{entry.label}</SelectItem>)}</SelectContent>
    </Select>
  );

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Crear devolución</DialogTitle>
          <DialogDescription>Consulte la admisión o transacción y seleccione los soportes enviados que deben corregirse.</DialogDescription>
        </DialogHeader>
        {confirming && record ? (
          <section aria-label="Resumen de la devolución" className="space-y-3 text-sm">
            <p><strong>Registro:</strong> {record.tipo === "admision" ? "Admisión" : "Transacción"} {record.numero} · {record.paciente}</p>
            <p><strong>Asesor responsable:</strong> {record.usuario_envia ?? "—"}</p>
            <p><strong>Motivo general:</strong> {general.trim()}</p>
            <ul className="space-y-2">
              {selected.map((entry) => (
                <li key={entry.target} className="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
                  <strong>{typeOf(entry.target)}</strong> · {reasonName(entry.reasonId)}
                  <p>{entry.observation.trim()}</p>
                </li>
              ))}
            </ul>
            <DialogFooter>
              <Button type="button" variant="outline" disabled={saving} onClick={() => setConfirming(false)}>Volver</Button>
              <Button type="button" disabled={saving} onClick={confirm}>{saving ? "Registrando…" : "Confirmar devolución"}</Button>
            </DialogFooter>
          </section>
        ) : (
          <div className="space-y-4">
            <SupportSearchCard searching={searching} onSearch={search} onClear={reset} />
            {notFound && <InlineAlert variant="warning">No se encontró el registro indicado.</InlineAlert>}
            {error && <InlineAlert variant="error">{error}</InlineAlert>}
            {record && (
              <>
                <dl className="grid gap-2 text-sm sm:grid-cols-3">
                  <div><dt className="text-xs text-gray-500">Registro</dt><dd>{record.tipo === "admision" ? "Admisión" : "Transacción"} {record.numero}</dd></div>
                  <div><dt className="text-xs text-gray-500">Paciente</dt><dd>{record.paciente}</dd></div>
                  <div><dt className="text-xs text-gray-500">Documento</dt><dd>{record.tipo_documento} {record.numero_documento}</dd></div>
                  <div><dt className="text-xs text-gray-500">Empresa / EPS</dt><dd>{record.empresa}</dd></div>
                  <div><dt className="text-xs text-gray-500">Número de factura</dt><dd>{record.numero_factura ?? "—"}</dd></div>
                  <div><dt className="text-xs text-gray-500">Fecha del registro</dt><dd>{formatDateTime(record.fecha)}</dd></div>
                  <div><dt className="text-xs text-gray-500">Asesor que envió</dt><dd>{record.usuario_envia ?? "—"}</dd></div>
                  <div><dt className="text-xs text-gray-500">Último envío exitoso</dt><dd>{formatDateTime(record.fecha_entrega_soportes)}</dd></div>
                </dl>
                {record.bloqueo && <InlineAlert variant="warning">{record.bloqueo}</InlineAlert>}
                <ul className="space-y-3" aria-label="Soportes enviados">
                  {record.soportes.map((support) => {
                    const entry = draft(support.id);
                    return (
                      <li key={support.id} className="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
                        <label className="flex items-start gap-3 text-sm">
                          <Checkbox checked={entry.selected} disabled={Boolean(record.bloqueo)} aria-label={`Devolver ${support.tipo_soporte}`} onCheckedChange={(checked) => patch(support.id, { selected: checked === true })} />
                          <span>
                            <strong>{support.tipo_soporte}</strong> · {supportLabel(support.tipo_soporte)}
                            <span className="block text-xs text-gray-500">{support.nombre_archivo} · {formatDateTime(support.fecha_envio)} · {support.usuario_envia ?? "—"} · {support.estado}</span>
                          </span>
                        </label>
                        {entry.selected && (
                          <div className="mt-3 grid gap-2 sm:grid-cols-2">
                            {reasonSelect(`Motivo de ${support.tipo_soporte}`, entry.reasonId, (value) => patch(support.id, { reasonId: value }))}
                            <Textarea aria-label={`Observación de ${support.tipo_soporte}`} placeholder="Observación obligatoria" value={entry.observation} maxLength={2000}
                              aria-invalid={attempted && !entry.observation.trim()} className="min-h-20" onChange={(event) => patch(support.id, { observation: event.target.value })} />
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
                {record.tipos_faltantes.length > 0 && !record.bloqueo && (
                  <details className="rounded-lg border border-dashed border-gray-300 p-3 text-sm dark:border-gray-700">
                    <summary className="cursor-pointer">Reportar un soporte que nunca fue adjuntado</summary>
                    <ul className="mt-3 space-y-3">
                      {record.tipos_faltantes.filter((code) => code !== "OTROS").map((code) => {
                        const target = `${MISSING}${code}`;
                        const entry = draft(target);
                        return (
                          <li key={target}>
                            <label className="flex items-center gap-3">
                              <Checkbox checked={entry.selected} aria-label={`Reportar faltante ${code}`} onCheckedChange={(checked) => patch(target, { selected: checked === true })} />
                              <span><strong>{code}</strong> · {supportLabel(code)} (no enviado)</span>
                            </label>
                            {entry.selected && (
                              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                                {reasonSelect(`Motivo de ${code}`, entry.reasonId, (value) => patch(target, { reasonId: value }))}
                                <Textarea aria-label={`Observación de ${code}`} placeholder="Observación obligatoria" value={entry.observation} maxLength={2000} className="min-h-20"
                                  aria-invalid={attempted && !entry.observation.trim()} onChange={(event) => patch(target, { observation: event.target.value })} />
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </details>
                )}
                <div className="grid gap-2 sm:grid-cols-2">
                  {reasonSelect("Motivo general (catálogo)", generalReason, setGeneralReason)}
                  <Textarea aria-label="Motivo general de la devolución" placeholder="Motivo general obligatorio" value={general} maxLength={2000} className="min-h-20"
                    aria-invalid={attempted && !general.trim()} onChange={(event) => setGeneral(event.target.value)} />
                </div>
                {attempted && !canReview && (
                  <InlineAlert variant="error">Seleccione al menos un soporte y registre la observación de cada uno y el motivo general.</InlineAlert>
                )}
                <DialogFooter>
                  <Button type="button" variant="outline" onClick={() => close(false)}>Cancelar</Button>
                  <Button type="button" disabled={Boolean(record.bloqueo)} onClick={review}>Revisar y confirmar</Button>
                </DialogFooter>
              </>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
