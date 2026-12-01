import { useState, type SubmitEvent } from "react";
import { FormDialog } from "@/components/shared/form-dialog";
import { useNotifyError } from "@/components/shared/toast/use-error-toast";
import { Field, FieldLabel } from "@/components/ui/field";
import { PasswordInput } from "@/components/shared/password-input";
import { ApiError } from "@/lib/http/api-error";
import { passwordMeetsPolicy, PASSWORD_VALIDATION_MESSAGE } from "@/lib/password-policy";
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
      description={`Asigna una contraseña temporal a ${user.nombre_usuario}. Se cerrarán sus sesiones y deberá cambiarla al iniciar sesión. Comunícasela por un canal seguro: no se mostrará después de guardarla.`}
      formId="reset-user-password" submitLabel="Restablecer" pendingLabel="Restableciendo…" pending={pending}>
      <form id="reset-user-password" onSubmit={submit} noValidate className="space-y-3">
        <Field>
          <FieldLabel htmlFor="temporary-password">Contraseña temporal</FieldLabel>
          <PasswordInput id="temporary-password" name="contrasena_temporal" autoComplete="off" required disabled={pending}
            toggleLabel="contraseña temporal" aria-invalid={!!fieldError} aria-describedby={fieldError ? "temporary-password-error" : "temporary-password-policy"}
            onChange={() => setFieldError("")} />
          {fieldError ? <p id="temporary-password-error" role="alert" className="text-sm text-red-600 dark:text-red-400">{fieldError}</p>
            : <p id="temporary-password-policy" className="text-sm text-gray-500 dark:text-gray-400">{PASSWORD_VALIDATION_MESSAGE}</p>}
        </Field>
      </form>
    </FormDialog>
  );
}
