import { useState } from "react";
import { DataTable, RowActionButton, usePagedQuery, type DataTableColumn } from "@/components/shared/data-table";
import { useToast } from "@/components/shared/toast/use-toast";
import { KeyIcon, LockIcon, UsersIcon } from "@/icons";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { CountIndicator } from "@/components/shared/count-indicator";
import { listRoles, roleErrorMessage } from "../api/roles-api";
import { RoleDrawer } from "../components/role-drawer";
import type { Role } from "../types";

const columns: DataTableColumn<Role>[] = [
  { id: "codigo", header: "Código", cell: row => <span className="font-medium break-all">{row.codigo}</span> },
  { id: "nombre", header: "Nombre", cell: row => row.nombre },
  { id: "descripcion", header: "Descripción", cell: row => row.descripcion || "—", className: "min-w-40 max-w-xs whitespace-normal" },
  { id: "estado", header: "Estado", cell: row => <StatusBadge estado={row.estado} /> },
  { id: "permisos", header: "Permisos asignados", cell: row => <CountIndicator icon={<KeyIcon />} count={row.permisos.length} label={`${row.permisos.length} ${row.permisos.length === 1 ? "permiso" : "permisos"}`} title={row.permisos.join(", ")} /> },
  { id: "usuarios_asignados", header: "Usuarios asignados", cell: row => <CountIndicator icon={<UsersIcon />} count={row.usuarios_asignados} label={`${row.usuarios_asignados} ${row.usuarios_asignados === 1 ? "usuario" : "usuarios"}`} />, className: "text-end tabular-nums" },
];

export default function RolesPage() {
  const query = usePagedQuery({ fetcher: listRoles, initialPageSize: 10 });
  const [drawer, setDrawer] = useState<{ role: Role | null } | null>(null);
  const toast = useToast();
  function openDrawer(role: Role) { setDrawer({ role }); }
  return <div className="space-y-6">
    <PageHeader icon={<LockIcon />} title="Administración de roles" description="Define los roles y los permisos que otorgan." />
    <DataTable title="Roles" columns={columns} rows={query.items} getRowId={row => row.id} loading={query.loading} error={query.error ? { message: roleErrorMessage(query.error), onRetry: query.reload } : null} total={query.total} page={query.page} pageSize={query.pageSize} onPageChange={query.setPage} onPageSizeChange={query.setPageSize} search={query.search} onSearchChange={query.setSearch} searchPlaceholder="Buscar roles" emptyState={{ title: "No hay roles", description: "Los roles del sistema son fijos." }} rowActions={row => <>
      {<RowActionButton aria-label={`Editar ${row.nombre}`} onClick={() => openDrawer(row)} />}
    </>} />
    {drawer && <RoleDrawer role={drawer.role} onClose={() => setDrawer(null)} onReload={query.reload} onSuccess={created => { setDrawer(null); toast.success(created ? "Rol creado correctamente." : "Rol actualizado correctamente."); }} />}
  </div>;
}
