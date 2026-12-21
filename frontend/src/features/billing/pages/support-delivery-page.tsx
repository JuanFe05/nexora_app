import { useMemo, useRef, useState } from "react";
import { useResourceSync } from "../../realtime/use-resource-sync";
import { Navigate, useSearchParams } from "react-router";
import { SupportReturnMode } from "./support-return-context";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { FileImport, useFileImport, type FileImportItem, type FileImportSlot } from "@/components/shared/file-import";
import { PageHeader } from "@/components/shared/page-header";
import { PageMeta } from "@/components/shared/page-meta";
import { useToast } from "@/components/shared/toast/use-toast";
import { InlineAlert } from "@/components/shared/inline-alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { ApiError } from "@/lib/http/api-error";
import { PERMISSIONS } from "@/features/auth/permissions";
import { useAuth } from "@/features/auth/use-auth";
import { DocumentTextIcon } from "@/icons";
import { deleteSupport, deliverSupports, downloadSupport, getSupportRecord, searchSupportRecord, uploadSupport } from "../api/supports-api";
import { SupportRecordCard } from "../components/support-record-card";
import { SupportSearchCard } from "../components/support-search-card";
import { SupportSummary } from "../components/support-summary";
import { SupportSendConfirmDialog } from "../components/support-send-confirm-dialog";
import { errorMessage } from "../sync-format";
import { supportTypesFor, MAX_OTHER_SUPPORTS, formatSize, validatePdf, type RecordKind, type StoredSupport, type SupportRecord, type SupportTypeCode } from "../support-types";

import { deriveSupportUploadState, uploadFailureMessage } from "../support-upload-state";

type Outcome = "idle" | "found" | "not-found" | "error";

const description = "Consulte una admisión o transacción y gestione sus soportes documentales.";

/** Envío de Soportes: search → record → upload tiles → summary and send. Reads only NEXORA's PostgreSQL. */
export default function SupportDeliveryPage() {
  const [params] = useSearchParams();
  const { hasPermission } = useAuth();
  if (params.has("devolucion")) return <SupportReturnMode key={params.get("devolucion")} id={params.get("devolucion") ?? ""} />;
  if (!hasPermission(PERMISSIONS.facturacionSoportesVer)) return <Navigate to="/" replace />;
  return <NormalSupportDeliveryPage />;
}

function NormalSupportDeliveryPage() {
  const toast = useToast();
  const { hasPermission } = useAuth();
  const [searching, setSearching] = useState(false);
  const [record, setRecord] = useState<SupportRecord | null>(null);
  const [outcome, setOutcome] = useState<Outcome>("idle");
  const lastQuery = useRef<{ kind: RecordKind; number: string } | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [toDelete, setToDelete] = useState<StoredSupport | null>(null);
  const [deleting, setDeleting] = useState(false);
  const busy = useRef(false);
  useResourceSync(record ? [`radicador:${record.tipo === "admision" ? "ADMISION" : "TRANSACCION"}`] : [], () => {
    if (!record || busy.current) return;
    const current = record;
    void getSupportRecord(current.tipo, current.id).then(fresh => {
      if (!busy.current) setRecord(previous => previous?.id === current.id && previous.tipo === current.tipo ? fresh : previous);
    }).catch(() => undefined);
  }, { eventFilter: event => {
    if (!record || busy.current) return false;
    if (event.type === "resync") return true;
    if (event.type !== "support.delivered" && event.type !== "radicador.changed") return false;
    const data = event.data;
    // A coarse invalidation (end of a synchronization run) names no record: refresh the open one.
    if (data && typeof data === "object" && "tipo_registro" in data && "id_registro" in data && data.tipo_registro == null && data.id_registro == null) return true;
    return Boolean(data && typeof data === "object" && "tipo_registro" in data && "id_registro" in data && data.tipo_registro === (record.tipo === "admision" ? "ADMISION" : "TRANSACCION") && data.id_registro === record.id);
  } });

  const canSend = hasPermission(PERMISSIONS.facturacionSoportesCargar);
  const canDelete = hasPermission(PERMISSIONS.facturacionSoportesEliminar) && !record?.numero_factura;
  const uploadAllowed = Boolean(record?.elegible) && canSend;
  // One slot per support type. Files are bound to the selected record (kind + id) when sent, never at selection time.
  const [extraOthers, setExtraOthers] = useState<string[]>([]);
  const nextOther = useRef(2);
  const [otherToRemove, setOtherToRemove] = useState<string | null>(null);
  const storedOthers = record?.soportes.filter((support) => support.tipo_soporte === "OTROS").length ?? 0;
  const visibleExtras = extraOthers.slice(0, Math.max(MAX_OTHER_SUPPORTS - storedOthers - 1, 0));
  const otherCards = 1 + visibleExtras.length;
  const canAddOther = uploadAllowed && storedOthers + otherCards < MAX_OTHER_SUPPORTS;
  // One single-file card per support. «OTROS» repeats as independent cards (ids OTROS, OTROS:2, OTROS:3), all titled «OTROS».
  const slots = useMemo<FileImportSlot[]>(() => (record ? supportTypesFor(record.tipo) : []).flatMap((type) => {
    const stored = record?.soportes.filter((support) => support.tipo_soporte === type.code).length ?? 0;
    const ids = type.code === "OTROS" ? ["OTROS", ...visibleExtras] : [type.code];
    return ids.map((id) => ({
      id, title: type.code, subtitle: type.label, ariaLabel: `${type.code} – ${type.label}`,
      inputLabel: `Seleccionar PDF para ${type.code}`, selectLabel: `Seleccionar archivo PDF de ${type.code}`,
      accept: [".pdf"], maxFiles: 1, hideHint: true, removable: type.code === "OTROS" && id !== "OTROS", maxBytes: record?.limite_bytes,
      required: type.required, satisfied: stored > 0, disabled: !uploadAllowed || (type.code === "OTROS" && stored >= MAX_OTHER_SUPPORTS),
    }));
  }), [record, uploadAllowed, visibleExtras]);
  const files = useFileImport({ slots, validateContent: (file, slot) => validatePdf(file, slot.maxBytes ?? Number.MAX_SAFE_INTEGER) });
  const items = files.items;
  // Reflect the import panel's existing required-slot state, without revalidating files.
  const uploadState = deriveSupportUploadState(slots, items, record?.soportes ?? []);
  const missingSupports = uploadState.missingRequired;
  const confirmationError = !uploadAllowed
    ? record?.motivo_no_elegible ?? "El registro ya no admite el envío de soportes."
    : files.hasInvalid ? "Corrija o quite los archivos con error para poder enviar."
    : uploadState.failedRequired.length > 0 ? uploadState.failedRequired.map(slot => uploadFailureMessage(slot.title)).join(" ")
    : missingSupports.length > 0 ? `Falta adjuntar los documentos obligatorios: ${missingSupports.map(slot => slot.title).join(", ")}.`
    : null;

  function removeOther(slotId: string) {
    items.filter((item) => item.slotId === slotId).forEach((item) => files.remove(item.id));
    setExtraOthers((ids) => ids.filter((id) => id !== slotId));
  }
  function requestRemoveOther(slotId: string) {
    if (items.some((item) => item.slotId === slotId)) setOtherToRemove(slotId);
    else removeOther(slotId);
  }

  async function search(kind: RecordKind, number: string) {
    if (busy.current) return;
    busy.current = true;
    setSearching(true);
    setRecord(null);
    setOutcome("idle");
    lastQuery.current = { kind, number };
    files.clear();
    setExtraOthers([]);
    try {
      setRecord(await searchSupportRecord(kind, number));
      setOutcome("found");
    } catch (cause) {
      setOutcome(cause instanceof ApiError && cause.status === 404 ? "not-found" : "error");
    } finally {
      busy.current = false;
      setSearching(false);
    }
  }

  function clearAll() {
    setRecord(null);
    setOutcome("idle");
    lastQuery.current = null;
    files.clear();
    setExtraOthers([]);
  }

  async function refresh(current: SupportRecord) {
    setRecord(await getSupportRecord(current.tipo, current.id));
  }

  /** Sends only `targets` (selected or failed files). Files already stored are never sent again. */
  async function send(targets: FileImportItem[]) {
    if (!record || busy.current || targets.length === 0) return;
    busy.current = true;
    setSending(true);
    let failures = 0;
    const completed = items.map(item => ({ ...item }));
    // Files that are neither stored nor part of this run keep the batch open: it is delivered only when none is left.
    const outstanding = items.filter((item) => item.status !== "success" && !targets.some((target) => target.id === item.id)).length;
    const previouslySent = items.some((item) => item.status === "success");
    try {
      // Re-validate the record with the backend right before sending.
      const fresh = await getSupportRecord(record.tipo, record.id);
      if (fresh.id !== record.id || fresh.tipo !== record.tipo) throw new Error("No se pudo validar el registro.");
      setRecord(fresh);
      if (!fresh.elegible) {
        toast.error(fresh.motivo_no_elegible ?? "El registro ya no admite el envío de soportes.");
        return;
      }
      // Each file is processed independently; a failure never stops the rest, and files
      // already sent are never sent again (only "selected" and "failed" items are queued).
      let stored = 0;
      for (const item of targets) {
        files.patch(item.id, { status: "uploading", message: undefined });
        try {
          const result = await uploadSupport(record.tipo, record.id, item.slotId.split(":")[0] as SupportTypeCode, item.file);
          stored += 1;
          Object.assign(completed.find(candidate => candidate.id === item.id)!, { status: "success", persistedId: result.id });
          files.patch(item.id, { status: "success", persistedId: result.id, message: "Enviado y almacenado correctamente." });
        } catch (cause) {
          failures += 1;
          files.patch(item.id, { status: "failed", message: uploadFailureMessage(item.slotId.split(":")[0]), detail: [errorMessage(cause, "No se pudo enviar el archivo.")] });
        }
      }
      // Verify references only after every request resolves. A visual success is not delivery authorization.
      let verified: SupportRecord | null = null;
      if (failures === 0 && outstanding === 0) {
        const markUnconfirmed = (affected: FileImportItem[]) => {
          for (const item of affected) {
            failures += 1;
            // Keep the reference for diagnostics; retry calls the idempotent upload API with the same file.
            files.patch(item.id, { status: "failed", message: uploadFailureMessage(item.slotId.split(":")[0]) });
          }
        };
        let confirmed: SupportRecord | null = null;
        try {
          confirmed = await getSupportRecord(record.tipo, record.id);
        } catch {
          markUnconfirmed(completed.filter(item => item.status === "success"));
          if (failures === 0) failures += 1;
        }
        if (confirmed) {
          const sameRecord = confirmed.id === record.id && confirmed.tipo === record.tipo;
          if (sameRecord) setRecord(confirmed);
          const state = deriveSupportUploadState(slots.map(slot => ({ ...slot, satisfied: false })), completed, sameRecord ? confirmed.soportes : []);
          const affected = completed.filter(item => item.status === "success" && (!sameRecord || !confirmed.soportes.some(support => support.id === item.persistedId && support.tipo_soporte === item.slotId.split(":")[0])));
          markUnconfirmed(affected);
          if (sameRecord && state.canDeliver && affected.length === 0) verified = confirmed;
          else {
            if (failures === 0) failures += 1;
            toast.error(state.missingRequired.map(slot => uploadFailureMessage(slot.title)).join(" ") || "No se pudo confirmar la persistencia de los soportes.");
          }
        }
        if (verified) {
          try {
            await deliverSupports(record.tipo, record.id);
          } catch (cause) {
            failures += 1;
            toast.error(errorMessage(cause, "Los archivos se almacenaron, pero no se pudo registrar la entrega."));
          }
          await refresh(record).catch(() => undefined);
        }
      } else await refresh(record).catch(() => undefined);
      if (failures === 0 && outstanding === 0) {
        toast.success("Los soportes fueron enviados y almacenados correctamente.");
      } else if (failures === 0) {
        toast.success("Los archivos se almacenaron. Aún hay archivos pendientes por enviar.");
      } else if (stored > 0 || previouslySent) {
        toast.error(`${failures} archivo(s) no se pudieron enviar; los demás quedaron almacenados. Puede reintentar solo los fallidos.`);
      } else toast.error(`${failures} archivo(s) no se pudieron enviar. Revise los errores.`);
    } catch (cause) {
      toast.error(errorMessage(cause, "No se pudo validar el registro."));
    } finally {
      busy.current = false;
      setSending(false);
      setConfirmOpen(false);
    }
  }

  async function view(support: StoredSupport) {
    if (!record) return;
    try {
      const blob = await downloadSupport(record.tipo, record.id, support.id);
      const url = URL.createObjectURL(blob);
      window.open(url, "_blank", "noopener");
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (cause) {
      toast.error(errorMessage(cause, "No se pudo abrir el soporte."));
    }
  }

  async function confirmDelete() {
    if (!record || !toDelete) return;
    setDeleting(true);
    try {
      await deleteSupport(record.tipo, record.id, toDelete.id);
      toast.success("El soporte fue eliminado.");
      setToDelete(null);
      await refresh(record);
    } catch (cause) {
      toast.error(errorMessage(cause, "No se pudo eliminar el soporte."));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <PageMeta description={description} />
      <PageHeader icon={DocumentTextIcon} title="Envío de Soportes" description={description} />
      <SupportSearchCard searching={searching} onSearch={search} onClear={clearAll} />
      {searching && <p role="status" className="flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400"><Spinner /> Consultando el registro…</p>}
      {!searching && !record && outcome === "idle" && (
        <Card aria-label="Sin consulta" className="text-center">
          <h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">Busque un registro para cargar soportes</h2>
          <p className="text-sm text-gray-500 dark:text-gray-400">Seleccione el tipo de registro e ingrese el número de admisión o transacción para consultar la información y cargar los soportes</p>
        </Card>
      )}
      {!searching && outcome === "not-found" && <InlineAlert variant="warning">No existe un registro que coincida con los datos ingresados.</InlineAlert>}
      {!searching && outcome === "error" && (
        <InlineAlert variant="error">
          <span>Ocurrió un problema al consultar el registro. </span>
          <Button type="button" variant="outline" size="sm" onClick={() => lastQuery.current && void search(lastQuery.current.kind, lastQuery.current.number)}>Volver a consultar</Button>
        </InlineAlert>
      )}
      {record && (
        <>
          <SupportRecordCard record={record} />
          <Card aria-label="Carga de soportes">
            <FileImport
              title="Carga de soportes" description={`Formato aceptado: PDF, máximo ${formatSize(record.limite_bytes)} por archivo.`}
              slots={slots} items={items} columns={4} hideMissingHint disabled={!uploadAllowed} pending={sending}
              onAdd={(slotId, picked) => void files.add(slotId, picked)} onRemove={files.remove} onRemoveSlot={requestRemoveOther} onReplace={(id, file) => void files.replace(id, file)}
              onRetry={(item) => void send([item])} onSubmit={() => setConfirmOpen(true)} onCancel={() => { files.clear(); setExtraOthers([]); }}
              addCard={canAddOther ? { title: "Agregar otro documento", description: `Puedes agregar hasta ${MAX_OTHER_SUPPORTS} documentos adicionales (OTROS)`, onClick: () => setExtraOthers((ids) => [...ids, `OTROS:${nextOther.current++}`]) } : undefined}
              submitLabel="Enviar soportes" pendingLabel="Enviando…" cancelLabel="Limpiar selección"
            />
          </Card>
          <SupportSummary selected={items} stored={record.soportes} canDelete={canDelete && record.elegible} onView={view} onDelete={setToDelete} onRemove={files.remove} />
        </>
      )}
      <SupportSendConfirmDialog open={confirmOpen} onOpenChange={(open) => { if (!sending) setConfirmOpen(open); }}
        items={items} gateError={confirmationError} uploadState={uploadState}
        sending={sending} onConfirm={() => void send(files.pending)} />
      <ConfirmDialog open={otherToRemove !== null} onOpenChange={(open) => { if (!open) setOtherToRemove(null); }} title="Eliminar categoría OTROS"
        description="Se eliminará esta tarjeta OTROS y el archivo seleccionado. Los documentos ya almacenados no se ven afectados." variant="danger" confirmLabel="Eliminar categoría"
        onConfirm={() => { if (otherToRemove) removeOther(otherToRemove); setOtherToRemove(null); }} />
      <ConfirmDialog open={toDelete !== null} onOpenChange={(open) => { if (!open && !deleting) setToDelete(null); }} title="Eliminar soporte"
        description={`¿Eliminar ${toDelete?.nombre_archivo ?? "el soporte"} del almacenamiento?`} variant="danger" confirmLabel="Eliminar"
        pending={deleting} onConfirm={() => void confirmDelete()} />
    </div>
  );
}
