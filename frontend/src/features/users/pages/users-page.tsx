import { useState, type ReactNode } from "react";
import { Pencil, ShieldCheck, Trash2 } from "lucide-react";
import { Tooltip, TooltipProvider, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip";
import { UserAccessDialog } from "../components/user-access-dialog";

import { DataTable, usePagedQuery } from "@/components/shared/data-table";
import { useToast } from "@/components/shared/toast/use-toast";
import { Button } from "@/components/ui/button";
import { PlusIcon, UsersIcon } from "@/icons";
import { PageHeader } from "@/components/shared/page-header";
import { listUsers } from "../api/users-api";
import { userError } from "../api/user-error";
import { DeleteUserDialog } from "../components/delete-user-dialog";

import { UserDrawer } from "../components/user-drawer";
import { userColumns } from "../components/user-columns";
import type { User } from "../types";
import { useUserPermissions } from "../hooks/use-user-permissions";

/** The route requires users.view; each mutation has its own independent permission. */
export default function UsersPage() {

  const permissions = useUserPermissions();
  const canEdit = permissions.update || permissions.deactivate || permissions.assignRoles;
  const query = usePagedQuery({ fetcher: listUsers, initialPageSize: 10 });
  const [editor, setEditor] = useState<{ user: User | null } | null>(null);
  const [deleting, setDeleting] = useState<User | null>(null);
  const [access, setAccess] = useState<User | null>(null);
  const toast = useToast();
  return <div className="space-y-6">
    <PageHeader icon={<UsersIcon />} title="Administración de usuarios" description="Gestiona las cuentas, los estados y los roles de acceso." />
    <DataTable title="Usuarios" columns={userColumns} rows={query.items} getRowId={user => user.id}
      loading={query.loading} error={query.error ? { message: userError(query.error).message, onRetry: query.reload } : null}
      total={query.total} page={query.page} pageSize={query.pageSize} pageSizeOptions={[10, 25, 50, 100]} onPageChange={query.setPage} onPageSizeChange={query.setPageSize}
      search={query.search} onSearchChange={query.setSearch} searchPlaceholder="Buscar usuarios"
      headerAction={permissions.create ? <Button type="button" onClick={() => { setEditor({ user: null }); }}><PlusIcon aria-hidden="true" />Nuevo usuario</Button> : undefined}
      emptyState={{ title: "No hay usuarios", description: "Crea el primer usuario para comenzar." }}
      rowActions={user => <>
        {canEdit && <AccessAction label={`Editar ${user.nombre_usuario}`} tooltip="Editar" onClick={() => setEditor({ user })}><Pencil aria-hidden="true" /></AccessAction>}
        <AccessAction label={`Gestionar accesos de ${user.nombre_usuario}`} tooltip="Gestionar accesos" onClick={() => setAccess(user)}><ShieldCheck aria-hidden="true" /></AccessAction>
        {permissions.delete && <AccessAction label={`Eliminar ${user.nombre_usuario}`} tooltip="Eliminar" danger onClick={() => setDeleting(user)}><Trash2 aria-hidden="true" /></AccessAction>}
      </>}
    />
    {editor && <UserDrawer user={editor.user} onClose={() => setEditor(null)} onFailed={query.reload} onSaved={() => {
      toast.success(editor.user ? "Usuario actualizado correctamente." : "Usuario creado correctamente.");
      setEditor(null);
      query.reload();
    }} />}
    {access && <UserAccessDialog user={access} onClose={() => setAccess(null)} onSaved={() => { toast.success("Accesos actualizados correctamente."); setAccess(null); query.reload(); }} />}
    {deleting && <DeleteUserDialog user={deleting} onClose={() => setDeleting(null)} onDeleted={() => {
      toast.success("Usuario eliminado correctamente.");
      setDeleting(null);
      query.reload();
    }} />}
  </div>;
}

function AccessAction({ label, tooltip, children, onClick, danger = false }: { label: string; tooltip: string; children: ReactNode; onClick: () => void; danger?: boolean }) {
 return <TooltipProvider><Tooltip><TooltipTrigger render={<Button variant="ghost" size="icon" aria-label={label} onClick={onClick} className={`size-10 min-h-9 min-w-9 rounded-lg transition-colors focus-visible:ring-3 focus-visible:ring-brand-500/30 [&_svg]:size-5 ${danger ? "text-error-500 hover:bg-error-50 dark:hover:bg-error-500/10" : "text-gray-500 hover:bg-brand-50 hover:text-brand-600 dark:hover:bg-brand-500/10"}`}>{children}</Button>} /><TooltipContent>{tooltip}</TooltipContent></Tooltip></TooltipProvider>;
}
