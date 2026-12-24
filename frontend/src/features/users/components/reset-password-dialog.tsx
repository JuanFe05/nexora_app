import { useState, type SubmitEvent } from "react";
import { Info } from "lucide-react";
import { FormDialog } from "@/components/shared/form-dialog";
import { useNotifyError } from "@/components/shared/toast/use-error-toast";
import { PasswordRequirements } from "@/components/shared/password-requirements";
import { Field, FieldLabel } from "@/components/ui/field";
import { PasswordInput } from "@/components/shared/password-input";
import { ApiError } from "@/lib/http/api-error";
import { evaluatePasswordPolicy, passwordMeetsPolicy, PASSWORD_VALIDATION_MESSAGE, type PasswordPolicyEvaluation } from "@/lib/password-policy";
import { resetUserPassword } from "../api/users-api";
import type { User } from "../types";

function resetFailure(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 403) return "No tienes permiso para restablecer la contraseña de este usuario.";
    if (error.status === 404) return "El usuario ya no está disponible.";
  }
  return "No se pudo confirmar el restablecimiento de la contraseña. Intenta de nuevo.";
}

export function ResetPasswordDialog({ user, onClose, onReset }: { user: User; onClose: () => void; onReset: () => void }) {
  const [pending, setPending] = useState(false);
  const [fieldError, setFieldError] = useState("");
  // Only the evaluation is kept in state, never the password itself (same pattern as user-fields).
  const [evaluation, setEvaluation] = useState<PasswordPolicyEvaluation>(() => evaluatePasswordPolicy(""));
  const notifyError = useNotifyError();

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const input = event.currentTarget.elements.namedItem("contrasena_temporal");
    if (!(input instanceof HTMLInputElement)) return;
    if (!passwordMeetsPolicy(input.value)) {
      setFieldError(PASSWORD_VALIDATION_MESSAGE);
      input.focus();
      return;
    }
    setPending(true);
    setFieldError("");
    try {
      const request = resetUserPassword(user.id, input.value);
      input.value = "";
      setEvaluation(evaluatePasswordPolicy(""));
      await request;
      onReset();
    } catch (error) {
      // Never render server details: validation responses can contain submitted values.
      if (error instanceof ApiError && error.status === 422) setFieldError(PASSWORD_VALIDATION_MESSAGE);
      else notifyError(resetFailure(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <FormDialog open onOpenChange={open => { if (!open) onClose(); }} title="Restablecer contraseña"
      titleClassName="text-xl font-semibold text-gray-800 dark:text-white/90"
      descriptionClassName="mt-1 text-sm"
      description={`Asigna una contraseña temporal a ${user.nombre_usuario}. Comunícasela por un canal seguro: no se mostrará después de guardarla.`}
      formId="reset-user-password" submitLabel="Restablecer" pendingLabel="Restableciendo…" pending={pending}>
      <form id="reset-user-password" onSubmit={submit} noValidate className="space-y-5">
        <div role="note" className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
          <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <p>Se cerrarán las sesiones de este usuario y deberá cambiar esta contraseña al iniciar sesión.</p>
        </div>
        <Field>
          <FieldLabel htmlFor="temporary-password">Contraseña temporal</FieldLabel>
          <PasswordInput id="temporary-password" name="contrasena_temporal" autoComplete="off" required disabled={pending}
            toggleLabel="contraseña temporal" aria-invalid={!!fieldError} aria-describedby={fieldError ? "temporary-password-error" : "temporary-password-policy"}
            onChange={event => {
              setEvaluation(evaluatePasswordPolicy(event.currentTarget.value));
              setFieldError("");
            }} />
          {fieldError ? <p id="temporary-password-error" role="alert" className="text-sm text-red-600 dark:text-red-400">{fieldError}</p>
            : <p id="temporary-password-policy" className="text-xs text-gray-500 dark:text-gray-400">{PASSWORD_VALIDATION_MESSAGE}</p>}
          <div className="mt-3 rounded-xl bg-gray-50 p-3 dark:bg-white/[0.03]">
            <PasswordRequirements evaluation={evaluation} showErrors={!!fieldError} compact />
          </div>
        </Field>
      </form>
    </FormDialog>
  );
}
