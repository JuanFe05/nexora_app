import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router";
import { InlineAlert } from "@/components/shared/inline-alert";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/features/auth/use-auth";
import { PERMISSIONS } from "@/features/auth/permissions";
import { loadPermissionOptions } from "@/features/roles/api/permission-options";
import { groupPermissionOptions } from "@/features/roles/components/permission-grid";
import type { PermissionOption } from "@/features/roles/types";
import { loadRoleOptions } from "../api/role-options";
import { assignUserRole, revokeUserRole } from "../api/users-api";
import { getUser, getExceptions, getEffectivePermissions, setException, removeException, type ExceptionType, type UserException, type EffectivePermissions } from "../api/user-access-api";
import { UserRoleChecklist } from "../components/user-role-checklist";
import type { User, RoleOption } from "../types";

// The parallel backend worker owns the shared permission catalog.
type Data = { user: User; roles: RoleOption[]; catalog: PermissionOption[]; exceptions: UserException[]; effective: EffectivePermissions };
export default function UserDetailPage() {
 const { id = "" } = useParams();
 const { hasPermission } = useAuth();
 const [data, setData] = useState<Data | null>(null);
 const [error, setError] = useState<string | null>(null);
 const [loading, setLoading] = useState(true);
 const [pending, setPending] = useState(false);
 const lock = useRef(false);
 const [revision, setRevision] = useState(0);
 const [search, setSearch] = useState("");
 const [confirmation, setConfirmation] = useState<{ permission: PermissionOption; tipo: ExceptionType } | null>(null);
 const canViewRoles = hasPermission(PERMISSIONS.rolesView);
 const canViewCatalog = hasPermission(PERMISSIONS.permissionsView);
 const canAssignRoles = hasPermission(PERMISSIONS.usersAssignRoles) && canViewRoles;
 const canAssign = hasPermission(PERMISSIONS.usersAssignPermissions) && hasPermission(PERMISSIONS.permissionsView);
 useEffect(() => {
  const controller = new AbortController();
  Promise.all([getUser(id, controller.signal), canViewRoles ? loadRoleOptions(controller.signal) : Promise.resolve([]), canViewCatalog ? loadPermissionOptions(controller.signal) : Promise.resolve([]), getExceptions(id, controller.signal), getEffectivePermissions(id, controller.signal)])
   .then(([user, roles, catalog, exceptions, effective]) => { if (!controller.signal.aborted) { setData({ user, roles, catalog, exceptions, effective }); setLoading(false); } })
   .catch(() => { if (!controller.signal.aborted) { setError("No se pudo cargar el usuario y sus permisos."); setLoading(false); } });
  return () => controller.abort();
 }, [id, revision, canViewRoles, canViewCatalog]);
 async function refresh() {
  const [user, exceptions, effective] = await Promise.all([getUser(id), getExceptions(id), getEffectivePermissions(id)]);
  setData(current => current ? { ...current, user, exceptions, effective } : null);
 }
 async function mutate(action: () => Promise<unknown>) {
  if (lock.current) return;
  lock.current = true; setPending(true); setError(null);
  try { await action(); await refresh(); setConfirmation(null); }
  catch { setError("No se pudo guardar o actualizar los permisos. Reintenta para consultar el estado actual."); }
  finally { lock.current = false; setPending(false); }
 }
 if (loading) return <p role="status">Cargando usuario…</p>;
 return <div className="space-y-6">
  <h1 className="text-2xl font-semibold">Detalle de usuario{data ? `: ${data.user.nombre_usuario}` : ""}</h1>
  {error && <InlineAlert variant="error"><span>{error}</span><Button onClick={() => { setError(null); setLoading(true); setRevision(n => n + 1); }}>Reintentar</Button></InlineAlert>}
  {data && <>
   <section aria-label="Roles asignados"><h2>Rol(es) asignado(s)</h2><UserRoleChecklist catalog={data.roles} selected={data.user.roles} loading={false} error={null} onRetry={() => setRevision(n => n + 1)} disabled={!canAssignRoles || pending} onChange={codes => {
    if (!canAssignRoles || pending) return;
    const changed = data.roles.find(role => codes.includes(role.codigo) !== data.user.roles.includes(role.codigo));
    if (changed) void mutate(() => codes.includes(changed.codigo) ? assignUserRole(id, changed.id) : revokeUserRole(id, changed.id));
   }} /></section>
   <section aria-label="Permisos efectivos" className="space-y-3"><h2>Permisos efectivos</h2>
    {!data.effective.permisos.length && <p>Sin permisos efectivos.</p>}
    {groupPermissionOptions(data.effective.permisos.map(code => data.catalog.find(p => p.codigo === code) ?? { id: code, codigo: code, nombre: code, modulo: code.split(".")[0], descripcion: null })).map(([module, permissions]) => <div key={module}><h3>{module}</h3><ul>{permissions.map(p => <li key={p.codigo}>{p.nombre}</li>)}</ul></div>)}
   </section>
   <section aria-label="Excepciones individuales" className="space-y-3 rounded-xl border border-warning-300 p-4"><h2>Excepciones individuales</h2>
    <p>Estos cambios son excepciones sobre el rol y afectan solo a este usuario.</p>
    <Input type="search" aria-label="Buscar permisos" value={search} onChange={e => setSearch(e.target.value)} />
    {!hasPermission(PERMISSIONS.permissionsView) && <InlineAlert>Necesitas identity.permissions.view para consultar el catálogo de permisos.</InlineAlert>}
    {data.catalog.filter(p => `${p.nombre} ${p.codigo} ${p.modulo}`.toLowerCase().includes(search.toLowerCase())).map(p => {
     const exception = data.exceptions.find(e => e.permiso === p.codigo);
     return <div key={p.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-gray-200 p-3"><span>{p.nombre}</span>
      {exception && <Switch aria-label={`Otorgar o revocar ${p.nombre}`} checked={exception.tipo === "otorgado"} disabled={!canAssign || pending} onCheckedChange={checked => setConfirmation({ permission: p, tipo: checked ? "otorgado" : "revocado" })} />}
      {exception && <Badge variant={exception.tipo === "otorgado" ? "warning" : "error"}>Excepción sobre el rol: {exception.tipo === "otorgado" ? "Otorgado" : "Revocado"}</Badge>}
      <div role="group" aria-label={`Excepción ${p.nombre}`}>{(["otorgado", "revocado"] as const).map(tipo => <Button key={tipo} variant={exception?.tipo === tipo ? "default" : "outline"} aria-pressed={exception?.tipo === tipo} aria-label={`${tipo === "otorgado" ? "Otorgar" : "Revocar"} ${p.nombre}`} disabled={!canAssign || pending} onClick={() => setConfirmation({ permission: p, tipo })}>{tipo === "otorgado" ? "Otorgar" : "Revocar"}</Button>)}</div>
      {exception && <Button variant="ghost" disabled={!canAssign || pending} onClick={() => { void mutate(() => removeException(id, p.id)); }}>Quitar excepción {p.nombre}</Button>}
     </div>;
    })}
    {data.exceptions.filter(e => !data.catalog.some(p => p.codigo === e.permiso)).map(e => <p key={e.permiso}>{e.permiso}: excepción {e.tipo}</p>)}
   </section>
   <ConfirmDialog open={!!confirmation} onOpenChange={open => { if (!open && !pending) setConfirmation(null); }} title="Confirmar excepción individual" description={`Esto afecta solo a este usuario, no a su rol ${data.user.roles.map(code => data.roles.find(r => r.codigo === code)?.nombre ?? code).join(", ") || "Sin rol"}`} pending={pending} pendingLabel="Guardando…" onConfirm={() => { if (confirmation && canAssign) void mutate(() => setException(id, confirmation.permission.id, confirmation.tipo)); }} />
  </>}
 </div>;
}
