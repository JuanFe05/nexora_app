import { useEffect, useRef, useState } from "react";
import { useFileImport, type FileImportItem, type FileImportSlot } from "@/components/shared/file-import";
import { useToast } from "@/components/shared/toast/use-toast";
import { ApiError } from "@/lib/http/api-error";
import { getReturn, startReturnManagement, resendReturn, uploadReturnCorrection } from "../api/returns-api";
import type { ReturnDetail, ReturnDocument } from "../return-types";
import { SUPPORT_MAX_BYTES, supportTypesFor, validatePdf } from "../support-types";
import { errorMessage } from "../sync-format";
import { useResourceSync } from "@/features/realtime/use-resource-sync";

import { useAuth } from "@/features/auth/use-auth";
import { PERMISSIONS } from "@/features/auth/permissions";

export function useSupportReturn(id: string) {
  const { user, roles, hasPermission } = useAuth();
  const userId = user?.id;
  const canCorrect = hasPermission(PERMISSIONS.facturacionDevolucionesCorregir);
  const managementStarted = useRef<string | null>(null);
  const [detail, setDetail] = useState<ReturnDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [resendFailed, setResendFailed] = useState(false);
  const busy = useRef(false);
  const toast = useToast();
  const [revision, setRevision] = useState(0);
  // Another session can change this return (reassignment, cancellation, resend): re-query it.
  useResourceSync(["devoluciones"], () => { if (!busy.current) setRevision(r => r + 1); });
  useEffect(() => {
    const controller = new AbortController();
    void getReturn(id, controller.signal).then(data => { if (!controller.signal.aborted) setDetail(data); }).catch(cause => {
      if (controller.signal.aborted) return;
      const messages: Record<number, string> = { 403: "No tiene permiso para gestionar esta devolución.", 404: "No se encontró la devolución.", 409: "Esta devolución ya no admite cambios." };
      setError(cause instanceof ApiError ? messages[cause.status] ?? errorMessage(cause, "No se pudo consultar la devolución.") : "No se pudo consultar la devolución.");
    });
    return () => controller.abort();
  }, [id, revision]);
  useEffect(() => {
    if (!detail || detail.id !== id || detail.estado !== "PENDIENTE" || !userId || detail.id_asignado !== userId || !canCorrect) return;
    const key = `${id}:${detail.ciclo}:${userId}`;
    if (managementStarted.current === key) return;
    managementStarted.current = key;
    void startReturnManagement(id).catch(() => { /* Opening management must never be blocked. */ });
  }, [detail, id, userId, canCorrect]);
  const teamReturn = Boolean(roles?.includes("COOR_ASESORES")) && detail?.id_asignado !== userId;
  const editable = !submitted && !teamReturn && (detail?.estado === "PENDIENTE" || detail?.estado === "EN_GESTION");
  const [extraOthers, setExtraOthers] = useState<number[]>([]);
  const limit = detail?.limite_bytes ?? SUPPORT_MAX_BYTES;
  // Only files uploaded in THIS cycle count as received; the previous cycle's files live in the history.
  const cycleUploads = new Map<string, ReturnDocument>();
  for (const doc of detail?.documentos ?? []) if (doc.estado === "CORREGIDO" && doc.versiones.some(version => version.origen === "CORRECCION")) cycleUploads.set(`${doc.tipo_soporte}:${doc.consecutivo ?? 1}`, doc);
  const applicable = new Set((detail?.soportes_a_cargar ?? []).map(slot => `${slot.tipo_soporte}:${slot.consecutivo}`));
  const storedOthers = [...applicable, ...cycleUploads.keys()].filter(key => key.startsWith("OTROS:")).map(key => Number(key.split(":")[1])).sort();
  const otherNumbers = [...new Set([...storedOthers, ...extraOthers])];
  if (!otherNumbers.length) otherNumbers.push(1);
  function addOther() {
    const next = [1, 2, 3].find(number => !otherNumbers.includes(number));
    if (next) setExtraOthers([...otherNumbers, next]);
  }
  const canAddOther = editable && detail?.tipo_registro === "ADMISION" && otherNumbers.length < 3;
  const slots: FileImportSlot[] = detail ? supportTypesFor(detail.tipo_registro === "ADMISION" ? "admision" : "transaccion").flatMap(type => (type.code === "OTROS" ? otherNumbers : [1]).map(number => ({
    id: type.code === "OTROS" ? `OTROS:${number}` : type.code, title: type.code, subtitle: type.label, ariaLabel: `${type.code} – ${type.label}`,
    inputLabel: `Seleccionar PDF para ${type.code}`, selectLabel: `Seleccionar archivo PDF de ${type.code}`,
    accept: [".pdf"], maxFiles: 1, hideHint: true, maxBytes: limit, required: type.required || applicable.has(`${type.code}:${number}`),
    satisfied: cycleUploads.has(`${type.code}:${number}`), disabled: !editable,
  }))) : [];
  const files = useFileImport({ slots, validateContent: (file, slot) => validatePdf(file, slot.maxBytes ?? limit) });

  async function finalize() {
    try {
      await resendReturn(id);
    } catch (cause) {
      setResendFailed(true);
      throw cause;
    }
    setResendFailed(false);
    setSubmitted(true);
    setDetail(current => current ? { ...current, estado: "REENVIADA" } : current);
    toast.success("Los soportes corregidos fueron reenviados al auxiliar de facturación.");
    setDetail(await getReturn(id));
  }

  /** Every required support is already stored in this cycle and nothing is waiting locally: only the resend is missing. */
  const storedComplete = Boolean(detail) && editable && files.items.length === 0 && slots.every(slot => !slot.required || slot.satisfied);

  async function retryResend() {
    if (busy.current || !editable || !(resendFailed || storedComplete) || files.items.some(item => item.status !== "success")) return;
    busy.current = true;
    setSending(true);
    setError(null);
    try { await finalize(); }
    catch (cause) { setError(errorMessage(cause, "No se pudo reenviar la devolución.")); }
    finally { busy.current = false; setSending(false); }
  }

  async function send(targets: FileImportItem[]) {
    const pending = targets.filter(item => item.status === "selected" || item.status === "failed");
    if (!detail || !editable || busy.current || !pending.length || files.hasInvalid) return;
    busy.current = true;
    setSending(true);
    setError(null);
    let failed = false;
    const outstanding = files.items.some(item => item.status !== "success" && !pending.some(target => target.id === item.id));
    try {
      for (const item of pending) {
        files.patch(item.id, { status: "uploading", message: undefined });
        try {
          const [type, number] = item.slotId.split(":");
          await uploadReturnCorrection(id, type, item.file, type === "OTROS" ? Number(number) : undefined);
          files.patch(item.id, { status: "success", message: "Corrección almacenada." });
        } catch (cause) {
          failed = true;
          files.patch(item.id, { status: "failed", message: errorMessage(cause, "No se pudo enviar el archivo.") });
        }
      }
      if (!failed && !outstanding) {
        await finalize();
      }
    } catch (cause) {
      setError(errorMessage(cause, "No se pudo reenviar la devolución."));
    } finally {
      busy.current = false;
      setSending(false);
      setConfirmOpen(false);
    }
  }
  return { addOther, canAddOther, detail, error, editable, limit, slots, files, sending, confirmOpen, setConfirmOpen, send, submitted, resendFailed, storedComplete, retryResend, cycleUploads };
}
