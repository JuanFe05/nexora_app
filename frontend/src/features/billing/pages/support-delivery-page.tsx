import { useRef, useState } from "react";
import { Send, Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { InlineAlert } from "@/components/shared/inline-alert";
import { PageHeader } from "@/components/shared/page-header";
import { PageMeta } from "@/components/shared/page-meta";
import { useToast } from "@/components/shared/toast/use-toast";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { PERMISSIONS } from "@/features/auth/permissions";
import { useAuth } from "@/features/auth/use-auth";
import { DocumentTextIcon } from "@/icons";
import { deleteSupport, deliverSupports, downloadSupport, getSupportRecord, searchSupportRecord, uploadSupport } from "../api/supports-api";
import { SupportRecordCard } from "../components/support-record-card";
import { SupportSearchCard } from "../components/support-search-card";
import { SupportSummary } from "../components/support-summary";
import { SupportUploadCard } from "../components/support-upload-card";
import { errorMessage } from "../sync-format";
import { SUPPORT_TYPES, fileKey, formatSize, validatePdf, type RecordKind, type SelectedFile, type StoredSupport, type SupportRecord, type SupportTypeCode } from "../support-types";

const description = "Busque una admisión o transacción y gestione sus soportes documentales.";

/** Envío de Soportes: search → record → upload tiles → summary and send. Reads only NEXORA's PostgreSQL. */
export default function SupportDeliveryPage() {
  const toast = useToast();
  const { hasPermission } = useAuth();
  const [searching, setSearching] = useState(false);
  const [record, setRecord] = useState<SupportRecord | null>(null);
  const [items, setItems] = useState<SelectedFile[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [toDelete, setToDelete] = useState<StoredSupport | null>(null);
  const [deleting, setDeleting] = useState(false);
  const busy = useRef(false);
  const counter = useRef(0);

  const canSend = hasPermission(PERMISSIONS.facturacionSoportesCargar);
  const canDelete = hasPermission(PERMISSIONS.facturacionSoportesEliminar) && !record?.numero_factura;
  const enabled = Boolean(record?.elegible) && canSend && !sending;
  const hasErrors = items.some((item) => item.status === "error");
  const sendable = items.filter((item) => item.status === "selected" || item.status === "failed");

  async function search(kind: RecordKind, number: string) {
    if (busy.current) return;
    busy.current = true;
    setSearching(true);
    setRecord(null);
    setItems([]);
    try {
      setRecord(await searchSupportRecord(kind, number));
    } catch (cause) {
      toast.error(errorMessage(cause, "No se pudo consultar el registro."));
    } finally {
      busy.current = false;
      setSearching(false);
    }
  }

  function clearAll() {
    setRecord(null);
    setItems([]);
  }

  async function add(type: SupportTypeCode, files: File[]) {
    if (!record) return;
    const single = !SUPPORT_TYPES.find((entry) => entry.code === type)?.multiple;
    const known = new Set(items.filter((item) => !(single && item.type === type)).map((item) => fileKey(item.file)));
    const added: SelectedFile[] = [];
    for (const file of files) {
      const key = fileKey(file);
      let error = known.has(key) ? "Este archivo ya está seleccionado." : await validatePdf(file, record.limite_bytes);
      if (!error && added.some((entry) => fileKey(entry.file) === key)) error = "Este archivo ya está seleccionado.";
      known.add(key);
      added.push({ id: `${type}-${++counter.current}`, type, file, status: error ? "error" : "selected", error: error ?? undefined });
    }
    setItems((current) => [...current.filter((item) => !(single && item.type === type)), ...added]);
  }

  const remove = (id: string) => setItems((current) => current.filter((item) => item.id !== id));
  const patch = (id: string, change: Partial<SelectedFile>) =>
    setItems((current) => current.map((item) => (item.id === id ? { ...item, ...change } : item)));

  async function refresh(current: SupportRecord) {
    setRecord(await getSupportRecord(current.tipo, current.id));
  }

  async function send() {
    if (!record || busy.current || hasErrors) return;
    busy.current = true;
    setSending(true);
    let failures = 0;
    try {
      // Re-validate the record with the backend right before sending.
      const fresh = await getSupportRecord(record.tipo, record.id);
      setRecord(fresh);
      if (!fresh.elegible) {
        toast.error(fresh.motivo_no_elegible ?? "El registro ya no admite el envío de soportes.");
        return;
      }
      // Each file is processed independently; a failure never stops the rest, and files
      // already sent are never sent again (only "selected" and "failed" items are queued).
      let stored = 0;
      for (const item of sendable) {
        patch(item.id, { status: "uploading", error: undefined });
        try {
          await uploadSupport(record.tipo, record.id, item.type, item.file);
          stored += 1;
          patch(item.id, { status: "sent" });
        } catch (cause) {
          failures += 1;
          patch(item.id, { status: "failed", error: errorMessage(cause, "No se pudo enviar el archivo.") });
        }
      }
      // The record is delivered only when the whole batch is stored (or already stored earlier).
      if (failures === 0) {
        try {
          if (stored > 0 || fresh.soportes.length > 0) await deliverSupports(record.tipo, record.id);
        } catch (cause) {
          failures += 1;
          toast.error(errorMessage(cause, "Los archivos se almacenaron, pero no se pudo registrar la entrega."));
        }
      }
      await refresh(record).catch(() => undefined);
      if (failures === 0) {
        setItems([]);
        toast.success("Los soportes fueron enviados y almacenados correctamente.");
      } else if (stored > 0 || items.some((item) => item.status === "sent")) {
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
      {record && (
        <>
          <SupportRecordCard record={record} />
          <section aria-label="Carga de soportes" className="flex flex-col gap-3">
            <h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">Carga de soportes</h2>
            <p className="text-xs text-gray-500 dark:text-gray-400">Solo PDF, máximo {formatSize(record.limite_bytes)} por archivo.</p>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {SUPPORT_TYPES.map((type) => (
                <SupportUploadCard key={type.code} code={type.code} label={type.label} multiple={type.multiple}
                  items={items.filter((item) => item.type === type.code)} disabled={!enabled} onAdd={add} onRemove={remove} />
              ))}
            </div>
          </section>
          <SupportSummary selected={items} stored={record.soportes} canDelete={canDelete && record.elegible} onView={view} onDelete={setToDelete} onRemove={remove} />
          <div className="flex flex-wrap justify-end gap-3">
            <Button type="button" variant="outline" size="lg" disabled={!items.length || sending} onClick={() => setItems([])}>
              <Trash2 aria-hidden="true" /> Limpiar selección
            </Button>
            <Button type="button" size="lg" disabled={!enabled || hasErrors || sendable.length === 0} onClick={() => setConfirmOpen(true)}>
              {sending ? <Spinner /> : <Send aria-hidden="true" />} Enviar soportes
            </Button>
          </div>
          {hasErrors && <InlineAlert variant="error">Corrija o retire los archivos con error para poder enviar.</InlineAlert>}
        </>
      )}
      <ConfirmDialog open={confirmOpen} onOpenChange={(open) => { if (!sending) setConfirmOpen(open); }} title="Confirmar envío de soportes"
        description={<ul className="list-disc ps-5">{sendable.map((item) => <li key={item.id}>{item.type}: {item.file.name} ({formatSize(item.file.size)})</li>)}</ul>}
        confirmLabel="Enviar" pending={sending} pendingLabel="Enviando…" onConfirm={() => void send()} />
      <ConfirmDialog open={toDelete !== null} onOpenChange={(open) => { if (!open && !deleting) setToDelete(null); }} title="Eliminar soporte"
        description={`¿Eliminar ${toDelete?.nombre_archivo ?? "el soporte"} del almacenamiento?`} variant="danger" confirmLabel="Eliminar"
        pending={deleting} onConfirm={() => void confirmDelete()} />
    </div>
  );
}
