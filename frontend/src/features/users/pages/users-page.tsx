import { useState } from "react";
import { KeyRound, Pencil, ShieldCheck, Trash2 } from "lucide-react";
import { UserAccessDialog } from "../components/user-access-dialog";

import { DataTable, usePagedQuery } from "@/components/shared/data-table";
import { useToast } from "@/components/shared/toast/use-toast";
import { Button } from "@/components/ui/button";
import { PlusIcon, UsersIcon } from "@/icons";
import { PageHeader } from "@/components/shared/page-header";
import { listUsers } from "../api/users-api";
import { userError } from "../api/user-error";
import { DeleteUserDialog } from "../components/delete-user-dialog";
import { ResetPasswordDialog } from "../components/reset-password-dialog";
import { ActionIconButton } from "@/components/shared/action-icon-button";

import { UserDrawer } from "../components/user-drawer";
import { userColumns } from "../components/user-columns";
import type { User } from "../types";
import { useUserPermissions } from "../hooks/use-user-permissions";

/** The route requires users.view; each mutation has its own independent permission. */
export default function UsersPage() {

  const permissions = useUserPermissions();
  const canEdit = permissions.update || permissions.deactivate;
  const query = usePagedQuery({ fetcher: listUsers, initialPageSize: 10 });
  const [editor, setEditor] = useState<{ user: User | null } | null>(null);
  const [deleting, setDeleting] = useState<User | null>(null);
  const [access, setAccess] = useState<User | null>(null);
  const [resetting, setResetting] = useState<User | null>(null);
  const toast = useToast();
  return <div className="space-y-6">
    <PageHeader icon={<UsersIcon />} title="Administración de usuarios" description="Gestiona las cuentas, los estados y los roles de acceso." />
    <DataTable title="Usuarios" columns={userColumns} rows={query.items} getRowId={user => user.id}
      loading={query.loading} error={query.error ? { message: userError(query.error).message, onRetry: query.reload } : null}
      total={query.total} page={query.page} pageSize={query.pageSize} pageSizeOptions={[10, 25, 50, 100]} onPageChange={query.setPage} onPageSizeChange={query.setPageSize}
      search={query.search} onSearchChange={query.setSearch} searchPlaceholder="Buscar usuarios"
      headerAction={permissions.create ? <Button type="button" onClick={() => { setEditor({ user: null }); }}><PlusIcon aria-hidden="true" />Nuevo usuario</Button> : undefined}
      emptyState={{ title: "No hay usuarios", description: "Crea el primer usuario para comenzar." }}
      rowActions={user => <div className="flex items-center gap-2">
        {canEdit && <ActionIconButton label={`Editar ${user.nombre_usuario}`} tooltip="Editar usuario" onClick={() => setEditor({ user })}><Pencil aria-hidden="true" /></ActionIconButton>}
        <ActionIconButton label={`Gestionar accesos de ${user.nombre_usuario}`} tone="security" tooltip="Gestionar accesos" onClick={() => setAccess(user)}><ShieldCheck aria-hidden="true" /></ActionIconButton>
        {permissions.resetPassword && <ActionIconButton label={`Restablecer contraseña de ${user.nombre_usuario}`} tone="security" tooltip="Restablecer contraseña" onClick={() => setResetting(user)}><KeyRound aria-hidden="true" /></ActionIconButton>}
        {permissions.delete && <ActionIconButton label={`Eliminar ${user.nombre_usuario}`} tooltip="Eliminar usuario" tone="danger" onClick={() => setDeleting(user)}><Trash2 aria-hidden="true" /></ActionIconButton>}
      </div>}
    />
    {editor && <UserDrawer user={editor.user} onClose={() => setEditor(null)} onFailed={query.reload} onSaved={() => {
      toast.success(editor.user ? "Usuario actualizado correctamente." : "Usuario creado correctamente.");
      setEditor(null);
      query.reload();
    }} />}
    {access && <UserAccessDialog user={access} onClose={() => setAccess(null)} onSaved={() => { toast.success("Accesos actualizados correctamente."); setAccess(null); query.reload(); }} />}
    {resetting && permissions.resetPassword && <ResetPasswordDialog user={resetting} onClose={() => setResetting(null)} onReset={() => {
      toast.success("Contraseña temporal asignada.");
      setResetting(null);
    }} />}
    {deleting && <DeleteUserDialog user={deleting} onClose={() => setDeleting(null)} onDeleted={() => {
      toast.success("Usuario eliminado correctamente.");
      setDeleting(null);
      query.reload();
    }} />}
  </div>;
}
