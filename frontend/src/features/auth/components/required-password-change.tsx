import { useState } from "react";
import { Info, LogOut, ShieldCheck } from "lucide-react";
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
    <main className="flex min-h-dvh items-center justify-center bg-gray-50 px-4 py-10 dark:bg-gray-900">
      <section aria-labelledby="required-password-title" className="w-full max-w-xl rounded-2xl border border-gray-200 bg-white p-6 shadow-theme-sm sm:p-8 dark:border-gray-800 dark:bg-surface-dark">
        <header className="flex flex-col items-center gap-4 text-center">
          <span aria-hidden="true" className="flex size-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-500 dark:bg-brand-500/10 dark:text-brand-400"><ShieldCheck className="size-7" /></span>
          <div className="space-y-2">
            <h1 id="required-password-title" className="text-2xl font-semibold text-gray-800 dark:text-white/90">Cambio de contraseña obligatorio</h1>
            <p className="text-sm text-gray-500 dark:text-gray-400">Protege tu cuenta con una contraseña personal antes de continuar.</p>
          </div>
        </header>
        <div role="note" className="mt-6 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
          <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <p>Debes reemplazar tu contraseña temporal por una contraseña personal para poder continuar.</p>
        </div>
        <div className="mt-6">
          {!saved ? (
            <PasswordEditor onSaved={() => {
              setSaved(true);
              void confirmChange();
            }} />
          ) : (
            <div className="space-y-4">
              {checking && <p role="status" className="text-sm text-gray-600 dark:text-gray-300">Verificando tu sesión…</p>}
              <Button type="button" size="xl" className="w-full" disabled={checking} onClick={() => void confirmChange()}>Verificar acceso</Button>
            </div>
          )}
        </div>
        <div className="mt-6 border-t border-gray-200 pt-5 dark:border-gray-800">
          <Button type="button" variant="ghost" className="w-full text-gray-600 dark:text-gray-300" onClick={() => void logout()}>
            <LogOut aria-hidden="true" />Cerrar sesión
          </Button>
        </div>
      </section>
    </main>
  );
}
