import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { DateField } from "@/components/shared/date-field";
import { FormDialog } from "@/components/shared/form-dialog";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/http/api-error";
import { requestSyncRun } from "../api/billing-api";
import { errorMessage, formatWindowDate } from "../sync-format";
import type { SyncEntity, SyncRequest, SyncScope } from "../sync-types";

const scopeOptions = {
  COMPLETA: { label: "Sincronización completa", hint: "Procesa catálogos, empresas, pacientes, admisiones y transacciones en orden de dependencia." },
  ADMISIONES: { label: "Sincronización de admisiones", hint: "Usa la fecha de admisión para seleccionar los registros." },
  TRANSACCIONES: { label: "Sincronización de transacciones", hint: "Usa la fecha del documento para seleccionar los registros." },
} satisfies Record<SyncScope, { label: string; hint: string }>;
const scopes = ["COMPLETA", "ADMISIONES", "TRANSACCIONES"] as const;
const orderedEntities: readonly SyncEntity[] = ["tipos_empresas", "tipos_documentos", "sexos", "estados_origen", "empresas", "pacientes", "admisiones", "transacciones"];
const formId = "manual-sync-form";
const initialField = "manual-sync-initial-date";
const finalField = "manual-sync-final-date";

export function ManualSyncDialog({ open, onClose, onAccepted }: { open: boolean; onClose: () => void; onAccepted: () => void }) {
  const [scope, setScope] = useState<SyncScope>("COMPLETA");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [validate, setValidate] = useState(false);
  const [request, setRequest] = useState<SyncRequest>();
  const [pending, setPending] = useState(false);
  const [submissionError, setSubmissionError] = useState<string>();
  const submitting = useRef(false);
  const stepFocus = useRef<HTMLParagraphElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const startError = !start ? "La fecha inicial es obligatoria." : undefined;
  const endError = !end ? "La fecha final es obligatoria."
    : start && end < start ? "La fecha final no puede ser anterior a la fecha inicial." : undefined;

  useLayoutEffect(() => {
    if (!open) return;
    if (request) stepFocus.current?.focus();
    else form.current?.querySelector<HTMLInputElement>(`#${initialField}`)?.focus();
  }, [open, request]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    if (!request) {
      setValidate(true);
      if (startError || endError) {
        const field = startError ? initialField : finalField;
        form.current?.querySelector<HTMLInputElement>(`#${field}`)?.focus();
        return;
      }
      setRequest({ alcance: scope, fecha_inicial: start, fecha_final: end });
      return;
    }

    submitting.current = true;
    setPending(true);
    setSubmissionError(undefined);
    try {
      await requestSyncRun(request);
      onAccepted();
      onClose();
    } catch (error: unknown) {
      setSubmissionError(error instanceof ApiError && error.status === 409
        ? "Ya hay una sincronización en curso o pendiente"
        : errorMessage(error, "No se pudo solicitar la sincronización."));
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={next => { if (!next && !submitting.current) onClose(); }}
      title={request ? "Confirmar sincronización" : "Sincronización manual"}
      description={request ? "Revisa los parámetros antes de enviar la solicitud." : "Selecciona el período y el alcance de la sincronización."}
      formId={formId}
      submitLabel={request ? "Confirmar sincronización" : "Revisar solicitud"}
      pendingLabel="Enviando…"
      pending={pending}
    >
      <form ref={form} id={formId} noValidate onSubmit={submit} className="space-y-4 py-2">
        {request ? (
          <>
            <p ref={stepFocus} tabIndex={-1} className="rounded-lg bg-gray-100 p-3 outline-none dark:bg-white/5">
              La solicitud se enviará al confirmar.
            </p>
            <dl className="grid gap-3 sm:grid-cols-2">
              <div><dt className="font-medium">Alcance</dt><dd>{scopeOptions[request.alcance].label}</dd></div>
              <div><dt className="font-medium">Período</dt><dd>{formatWindowDate(request.fecha_inicial)} — {formatWindowDate(request.fecha_final)}</dd></div>
            </dl>
            <div>
              <p id="manual-sync-entities" className="font-medium">Entidades en orden de procesamiento</p>
              <ol aria-labelledby="manual-sync-entities" className="list-decimal ps-6">
                {orderedEntities.map((entity, index) => {
                  if ((entity === "admisiones" && scope === "TRANSACCIONES") || (entity === "transacciones" && scope === "ADMISIONES")) return null;
                  return <li key={entity} value={index + 1}>{entity}</li>;
                })}
              </ol>
            </div>
            <p className="text-gray-500 dark:text-gray-400">Los estados de gestión no se sincronizan.</p>
            {submissionError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800 dark:bg-red-500/15 dark:text-red-300">{submissionError}</p>}
            <Button type="button" variant="outline" disabled={pending} onClick={() => {
              setRequest(undefined);
              setSubmissionError(undefined);
            }}>Editar parámetros</Button>
          </>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <DateField id={initialField} label="Fecha inicial" value={start} onChange={setStart} required error={validate ? startError : undefined} />
              <DateField id={finalField} label="Fecha final" value={end} onChange={setEnd} required error={validate ? endError : undefined} />
            </div>
            <fieldset className="space-y-2">
              <legend className="mb-2 font-medium">Alcance</legend>
              {scopes.map(value => {
                const id = `manual-sync-scope-${value.toLowerCase()}`;
                return (
                  <div key={value} className="grid grid-cols-[auto_1fr] items-start gap-x-3 rounded-lg border border-gray-200 p-3 has-checked:border-brand-500 dark:border-gray-700">
                    <input id={id} name="scope" type="radio" value={value} checked={scope === value} onChange={() => setScope(value)} aria-describedby={`${id}-hint`} className="mt-1 accent-brand-500" />
                    <label htmlFor={id} className="cursor-pointer font-medium">{scopeOptions[value].label}</label>
                    <p id={`${id}-hint`} className="col-start-2 text-xs text-gray-500 dark:text-gray-400">{scopeOptions[value].hint}</p>
                  </div>
                );
              })}
            </fieldset>
          </>
        )}
      </form>
    </FormDialog>
  );
}
