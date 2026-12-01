import { useState } from "react";
import { useErrorToast } from "@/components/shared/toast/use-error-toast";
import { Button } from "@/components/ui/button";
import { PasswordEditor } from "@/features/profile/components/password-form";
import { useAuth } from "../use-auth";

export function RequiredPasswordChange() {
  const { logout, reloadPrincipal, passwordChangeRequired } = useAuth();
  const [saved, setSaved] = useState(false);
  const [checking, setChecking] = useState(false);
  // reloadPrincipal can resolve without updating the principal. The guard stays mounted in that case.
  useErrorToast(saved && !checking && passwordChangeRequired
    ? "No se pudo confirmar el acceso. Vuelve a verificar o inicia sesión con tu nueva contraseña."
    : null);

  async function confirmChange() {
    setChecking(true);
    try {
      await reloadPrincipal();
    } catch {
      // The unchanged principal keeps the retry available and triggers the fallback notification.
    } finally {
      setChecking(false);
    }
  }

  return (
    <main className="mx-auto max-w-lg space-y-5 px-6 py-12">
      <h1 className="text-xl font-semibold text-gray-800 dark:text-white/90">Cambio de contraseña obligatorio</h1>
      {!saved ? <>
        <p className="text-sm text-gray-600 dark:text-gray-300">Para continuar, reemplaza tu contraseña temporal por una contraseña personal.</p>
        <PasswordEditor onSaved={() => {
          setSaved(true);
          void confirmChange();
        }} />
      </> : <>
        {checking && <p role="status" className="text-sm text-gray-600 dark:text-gray-300">Verificando tu sesión…</p>}
        <Button type="button" disabled={checking} onClick={() => void confirmChange()}>Verificar acceso</Button>
      </>}
      <Button type="button" variant="outline" onClick={() => void logout()}>Cerrar sesión</Button>
    </main>
  );
}
