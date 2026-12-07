import { TriangleAlert } from "lucide-react";
import { useRef, useState } from "react";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { useToast } from "@/components/shared/toast/use-toast";
import { deleteUser } from "../api/users-api";
import { userError } from "../api/user-error";
import type { User } from "../types";

export function DeleteUserDialog({ user, onClose, onDeleted }: { user: User; onClose: () => void; onDeleted: () => void }) {
  const [pending, setPending] = useState(false);
  const toast = useToast();
  const busy = useRef(false);
  async function confirm() {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    try {
      await deleteUser(user.id);
      onDeleted();
    } catch (failure: unknown) {
      toast.error(userError(failure).message);
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  return <ConfirmDialog open onOpenChange={open => { if (!open && !pending) onClose(); }} title="Eliminar usuario" description={<>
    <span aria-hidden="true" className="mb-4 flex size-12 items-center justify-center rounded-xl bg-error-50 text-error-600 dark:bg-error-500/10 dark:text-error-400"><TriangleAlert className="size-6" /></span>
    <span className="block font-medium break-words">¿Eliminar al usuario «{user.nombre_usuario}»?</span>
    <span className="mt-2 block">La cuenta y sus accesos se eliminarán permanentemente. Esta acción no se puede deshacer.</span>
  </>} confirmLabel="Eliminar usuario" variant="danger" pending={pending} onConfirm={() => { void confirm(); }} />;
}
