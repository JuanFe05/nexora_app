import { useId, useRef, useState, type FormEvent } from "react";
import { evaluatePasswordPolicy } from "@/lib/password-policy";
import { FormDialog } from "@/components/shared/form-dialog";
import { useUserPermissions } from "../hooks/use-user-permissions";
import { useToast } from "@/components/shared/toast/use-toast";
import { useUserSave } from "../hooks/use-user-save";
import { userValues, validateUser } from "../hooks/user-validation";
import type { User, UserFieldErrors, UserValues } from "../types";
import { UserFields } from "./user-fields";

export function UserDrawer({ user, onClose, onSaved, onFailed }: {
  user: User | null; onClose: () => void; onSaved: () => void; onFailed: () => void;
}) {
  const formId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [values, setValues] = useState(() => userValues(user));
  const [errors, setErrors] = useState<UserFieldErrors>({});
  const [evaluation, setEvaluation] = useState(() => evaluatePasswordPolicy(""));
  const [passwordTouched, setPasswordTouched] = useState(false);
  const [passwordsMatch, setPasswordsMatch] = useState<boolean | null>(null);
  const [secretGeneration, setSecretGeneration] = useState(0);
  function resetPasswordPresentation() {
    setEvaluation(evaluatePasswordPolicy(""));
    setPasswordTouched(false);
    setPasswordsMatch(null);
  }
  const toast = useToast();
  const permissions = useUserPermissions();
  const { save, pending, createdUser } = useUserSave(user, permissions);
  const personalEditable = user ? permissions.update : permissions.create && !createdUser;
  const canSave = user ? permissions.update || permissions.deactivate : permissions.create;

  function focusError(nextErrors: UserFieldErrors) {
    const first = Array.from(formRef.current?.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input, select") ?? []).find(input => nextErrors[input.name as keyof UserFieldErrors]);
    first?.focus();
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (!canSave) { onClose(); return; }
    const form = event.currentTarget;
    const password = form.elements.namedItem("contrasena") as HTMLInputElement | null;
    const confirmation = form.elements.namedItem("confirmar_contrasena") as HTMLInputElement | null;
    const data = new FormData(form);
    const secret = data.get("contrasena");
    const submitted = { ...values, contrasena: typeof secret === "string" ? secret : "" };
    const nextErrors = validateUser(submitted, user ?? createdUser);
    if (!user && !createdUser && data.get("confirmar_contrasena") !== submitted.contrasena) {
      nextErrors.confirmar_contrasena = "Las contraseñas no coinciden.";
    }
    if (user) {
      for (const name of Object.keys(nextErrors) as (keyof UserValues)[]) {
        if (name === "estado" ? !permissions.deactivate : !permissions.update) delete nextErrors[name];
      }
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) { focusError(nextErrors); return; }
    const request = save(submitted);
    if (password) password.value = "";
    if (confirmation) confirmation.value = "";
    resetPasswordPresentation();
    setSecretGeneration(previous => previous + 1);
    submitted.contrasena = "";
    data.delete("contrasena");
    data.delete("confirmar_contrasena");
    const result = await request;
    if (result.ok) onSaved();
    else {
      setErrors(result.fields);
      toast.error(result.message);
      focusError(result.fields);
      onFailed();
    }
  }

  return <FormDialog className="sm:max-w-3xl" open onOpenChange={open => { if (!open) onClose(); }} title={user ? `Editar usuario: ${user.nombre_usuario}` : "Nuevo usuario"} description={user ? "Edita la cuenta, los datos personales y el estado. Los accesos se gestionan desde el escudo." : "Los campos con * son obligatorios."} formId={formId} pending={pending} submitLabel={canSave ? "Guardar" : "Cerrar"}>
    <form id={formId} ref={formRef} onSubmit={event => { void submit(event); }} noValidate onReset={resetPasswordPresentation} className="space-y-6 py-4">
      <fieldset disabled={pending} className="space-y-6">
        <UserFields values={values} errors={errors} editing={!!user} personalEditable={personalEditable} statusEditable={permissions.deactivate} evaluation={evaluation} showPasswordErrors={passwordTouched || !!errors.contrasena} onPasswordBlur={() => setPasswordTouched(true)} passwordsMatch={passwordsMatch} onPasswordsMatchChange={setPasswordsMatch} secretGeneration={secretGeneration} onPasswordChange={next => {
          setEvaluation(next);
          setErrors(current => ({ ...current, contrasena: undefined, confirmar_contrasena: undefined }));
        }} onConfirmationChange={() => setErrors(current => ({ ...current, confirmar_contrasena: undefined }))} onChange={(name, value) => {
          setValues(current => ({ ...current, [name]: value }));
          setErrors(current => ({ ...current, [name]: undefined }));
        }} />
        {user && personalEditable && <p className="text-sm text-gray-500 dark:text-gray-400">Los campos opcionales ya guardados no pueden vaciarse: el backend no admite valores nulos.</p>}
      </fieldset>
    </form>
  </FormDialog>;
}
