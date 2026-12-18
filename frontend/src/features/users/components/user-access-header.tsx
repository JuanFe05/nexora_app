import { DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/shared/status-badge";
import type { User } from "../types";
import type { Role } from "@/features/roles/types";

/** User summary: no avatar or initials, one horizontal band of labelled facts (wraps on narrow widths). */
export function UserAccessHeader({ user, roles }: { user: User; roles: Role[] }) {
  const fullName = [user.primer_nombre, user.segundo_nombre, user.primer_apellido, user.segundo_apellido].filter(Boolean).join(" ");
  const codes = [...new Set(user.roles)];
  const fact = "min-w-0 space-y-0.5";
  const label = "text-xs text-gray-500 dark:text-gray-400";
  return (
    <DialogHeader className="min-w-0 shrink-0 pr-8">
      <DialogTitle>Accesos de usuario</DialogTitle>
      <DialogDescription>Administra los roles, permisos efectivos y excepciones de esta cuenta</DialogDescription>
      <div className="grid min-w-0 gap-x-6 gap-y-3 rounded-xl border border-gray-200 p-4 text-sm sm:grid-cols-2 lg:grid-cols-[1.2fr_1fr_auto_1.2fr_1.5fr] dark:border-gray-800">
        <div className={fact}><p className={label}>Nombre completo</p><p className="break-words font-semibold text-gray-800 dark:text-white/90">{fullName || "—"}</p></div>
        <div className={fact}><p className={label}>Usuario</p><p className="break-all text-gray-800 dark:text-white/90">{user.nombre_usuario}</p></div>
        <div className={fact}><p className={label}>Estado</p><StatusBadge estado={user.estado} /></div>
        <div className={fact}><p className={label}>Correo electrónico</p><p className="break-all text-gray-800 dark:text-white/90">{user.correo || "—"}</p></div>
        <div className={`${fact} sm:col-span-2 lg:col-span-1`}>
          <p className={label}>Roles asignados ({codes.length})</p>
          <div className="flex flex-wrap gap-2">
            {codes.length ? codes.map(code => <Badge key={code} variant="brand">{roles.find(r => r.codigo === code)?.nombre ?? code}</Badge>) : <span className="text-gray-500 dark:text-gray-400">Sin roles</span>}
          </div>
        </div>
      </div>
    </DialogHeader>
  );
}
