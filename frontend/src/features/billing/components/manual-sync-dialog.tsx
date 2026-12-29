import { useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { DateField } from "@/components/shared/date-field";
import { FormDialog } from "@/components/shared/form-dialog";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/http/api-error";
import { CalendarIcon, RefreshCwIcon, UsersIcon } from "@/icons";
import { CircleAlertIcon } from "@/icons/circle-alert";
import { requestSyncRun } from "../api/billing-api";
import { errorMessage, formatWindowDate } from "../sync-format";
import type { SyncEntity, SyncRequest, SyncScope } from "../sync-types";

const scopeOptions = {
  COMPLETA: { label: "Sincronización completa", hint: "Procesa catálogos, empresas, pacientes, admisiones y transacciones en orden de dependencia." },
  ADMISIONES: { label: "Sincronización de admisiones", hint: "Usa la fecha de admisión para seleccionar los registros." },
  TRANSACCIONES: { label: "Sincronización de transacciones", hint: "Usa la fecha del documento para seleccionar los registros." },
} satisfies Record<SyncScope, { label: string; hint: string }>;
const scopes = ["COMPLETA", "ADMISIONES", "TRANSACCIONES"] as const;
const scopeIcons = {
  COMPLETA: <RefreshCwIcon className="size-5" />,
  ADMISIONES: <UsersIcon className="size-5" />,
  TRANSACCIONES: <CalendarIcon className="size-5" />,
} satisfies Record<SyncScope, ReactNode>;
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
            <div ref={stepFocus} tabIndex={-1} className="flex items-start gap-3 rounded-xl border border-brand-200 bg-brand-50 p-4 outline-none dark:border-brand-500/30 dark:bg-brand-500/10">
              <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand-500 text-white"><CircleAlertIcon className="size-5" /></span>
              <p className="text-sm text-gray-700 dark:text-gray-300">La solicitud se enviará al confirmar.</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <section aria-labelledby="manual-sync-scope-summary" className="rounded-xl border border-gray-200 p-4 dark:border-gray-800">
                <h3 id="manual-sync-scope-summary" className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">Alcance de sincronización</h3>
                <p className="mt-1 text-sm font-semibold text-gray-800 dark:text-white/90">{scopeOptions[request.alcance].label}</p>
              </section>
              <section aria-labelledby="manual-sync-period-summary" className="rounded-xl border border-gray-200 p-4 dark:border-gray-800">
                <h3 id="manual-sync-period-summary" className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">Período seleccionado</h3>
                <p className="mt-1 text-sm font-semibold text-gray-800 dark:text-white/90">{formatWindowDate(request.fecha_inicial)} — {formatWindowDate(request.fecha_final)}</p>
              </section>
            </div>
            <section aria-labelledby="manual-sync-entities" className="rounded-xl border border-gray-200 p-4 dark:border-gray-800">
              <h3 id="manual-sync-entities" className="text-sm font-semibold text-gray-800 dark:text-white/90">Entidades en orden de procesamiento</h3>
              <ol aria-labelledby="manual-sync-entities" className="mt-3 grid gap-1.5 text-sm text-gray-700 sm:grid-cols-2 dark:text-gray-300">
                {orderedEntities.map((entity, index) => {
                  if ((entity === "admisiones" && scope === "TRANSACCIONES") || (entity === "transacciones" && scope === "ADMISIONES")) return null;
                  return <li key={entity} value={index + 1} className="rounded-md bg-gray-50 px-3 py-1.5 dark:bg-white/5">{entity}</li>;
                })}
              </ol>
            </section>
            <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-500/30 dark:bg-amber-500/10">
              <span aria-hidden="true" className="mt-0.5 text-amber-600 dark:text-amber-400"><CircleAlertIcon className="size-5" /></span>
              <p className="text-sm text-amber-800 dark:text-amber-300">Los estados de gestión no se sincronizan.</p>
            </div>
            {submissionError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-500/30 dark:bg-red-500/15 dark:text-red-300">{submissionError}</p>}
            <div>
              <Button type="button" variant="outline" disabled={pending} onClick={() => {
                setRequest(undefined);
                setSubmissionError(undefined);
              }}>Editar parámetros</Button>
            </div>
          </>
        ) : (
          <>
            <section aria-labelledby="manual-sync-period" className="space-y-3">
              <h3 id="manual-sync-period" className="text-sm font-semibold text-gray-800 dark:text-white/90">Período</h3>
              <div className="grid gap-4 rounded-xl border border-gray-200 bg-gray-50 p-4 sm:grid-cols-2 dark:border-gray-800 dark:bg-white/2">
                <DateField id={initialField} label="Fecha inicial" value={start} onChange={setStart} required error={validate ? startError : undefined} />
                <DateField id={finalField} label="Fecha final" value={end} onChange={setEnd} required error={validate ? endError : undefined} />
              </div>
            </section>
            <fieldset className="space-y-3">
              <legend className="mb-1 text-sm font-semibold text-gray-800 dark:text-white/90">Alcance</legend>
              <div className="grid gap-3">
                {scopes.map(value => {
                  const id = `manual-sync-scope-${value.toLowerCase()}`;
                  const selected = scope === value;
                  return (
                    <div key={value} className={`flex items-start gap-3 rounded-xl border p-4 transition-colors ${selected ? "border-brand-500 bg-brand-50 ring-2 ring-brand-500/20 dark:border-brand-500 dark:bg-brand-500/10" : "border-gray-200 hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-white/5"}`}>
                      <span aria-hidden="true" className={`flex size-10 shrink-0 items-center justify-center rounded-lg ${selected ? "bg-brand-500 text-white" : "bg-gray-100 text-gray-600 dark:bg-white/5 dark:text-gray-300"}`}>
                        {scopeIcons[value]}
                      </span>
                      <div className="min-w-0 flex-1">
                        <label htmlFor={id} className="block cursor-pointer text-sm font-semibold text-gray-800 dark:text-white/90">{scopeOptions[value].label}</label>
                        <p id={`${id}-hint`} className="mt-1 text-xs text-gray-500 dark:text-gray-400">{scopeOptions[value].hint}</p>
                      </div>
                      <input id={id} name="scope" type="radio" value={value} checked={selected} onChange={() => setScope(value)} aria-describedby={`${id}-hint`} className="mt-1 size-4 shrink-0 accent-brand-500" />
                    </div>
                  );
                })}
              </div>
            </fieldset>
          </>
        )}
      </form>
    </FormDialog>
  );
}
