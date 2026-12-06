import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { PageHeader } from "@/components/shared/page-header";
import { UsersIcon } from "@/icons";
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
import { getUser, getExceptions, getEffectivePermissions, setException, removeException, type ExceptionType } from "../api/user-access-api";
import { UserRoleChecklist } from "../components/user-role-checklist";

function useResource<T>(loader: (signal: AbortSignal) => Promise<T>, dependencies: unknown[]) {
 const [value, setValue] = useState<T | null>(null);
 const [error, setError] = useState(false);
 const [loading, setLoading] = useState(true);
 const [revision, setRevision] = useState(0);
 useEffect(() => {
  const controller = new AbortController();
  setLoading(true); setError(false); setValue(null);
  loader(controller.signal).then(result => { if (!controller.signal.aborted) setValue(result); })
   .catch(() => { if (!controller.signal.aborted) setError(true); })
   .finally(() => { if (!controller.signal.aborted) setLoading(false); });
  return () => controller.abort();
 // Loaders are defined by the explicit resource keys, not their function identity.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 }, [...dependencies, revision]);
 return { value, error, loading, retry: () => setRevision(n => n + 1) };
}
function ResourceError({ message, onRetry }: { message: string; onRetry: () => void }) {
 return <InlineAlert variant="error">{message}<Button variant="outline" onClick={onRetry}>Reintentar</Button></InlineAlert>;
}
const card = "space-y-4 rounded-2xl border border-gray-200 bg-white p-5 sm:p-6 dark:border-gray-800 dark:bg-white/3";
const heading = "text-lg font-semibold text-gray-800 dark:text-white/90";
export default function UserDetailPage() {
 const { id = "" } = useParams();
 const { hasPermission } = useAuth();
 const [error, setError] = useState<string | null>(null);
 const [pending, setPending] = useState(false);
 const lock = useRef(false);
 const [search, setSearch] = useState("");
 const [confirmation, setConfirmation] = useState<{ permission: PermissionOption; tipo: ExceptionType } | null>(null);
 const canViewRoles = hasPermission(PERMISSIONS.rolesView);
 const canViewCatalog = hasPermission(PERMISSIONS.permissionsView);
 const canAssignRoles = hasPermission(PERMISSIONS.usersAssignRoles) && canViewRoles;
 const canAssign = hasPermission(PERMISSIONS.usersAssignPermissions) && hasPermission(PERMISSIONS.permissionsView);
 const user = useResource(signal => getUser(id, signal), [id]);
 const roles = useResource(signal => canViewRoles ? loadRoleOptions(signal) : Promise.resolve([]), [id, canViewRoles]);
 const catalog = useResource(signal => canViewCatalog ? loadPermissionOptions(signal) : Promise.resolve([]), [id, canViewCatalog]);
 const exceptions = useResource(signal => getExceptions(id, signal), [id]);
 const effective = useResource(signal => getEffectivePermissions(id, signal), [id]);
 const data = user.value ? { user: user.value, roles: roles.value ?? [], catalog: catalog.value ?? [], exceptions: exceptions.value ?? [], effective: effective.value ?? { roles: [], permisos: [] } } : null;
 function refresh() { user.retry(); exceptions.retry(); effective.retry(); }
 async function mutate(action: () => Promise<unknown>) {
  if (lock.current) return;
  lock.current = true; setPending(true); setError(null);
  try { await action(); refresh(); setConfirmation(null); }
  catch { setError("No se pudo guardar o actualizar los permisos. Reintenta para consultar el estado actual."); }
  finally { lock.current = false; setPending(false); }
 }
 if (user.loading) return <p role="status">Cargando usuario…</p>;
 return <div className="space-y-6">
  <Link to="/configuracion/usuarios" className="inline-flex text-sm font-medium text-brand-500 hover:underline">← Volver a usuarios</Link>
  <PageHeader icon={<UsersIcon />} title={data ? `Detalle de usuario: ${data.user.nombre_usuario}` : "Detalle de usuario"} description="Gestiona los roles y las excepciones de acceso de esta cuenta." />
  {user.error && <ResourceError message="No se pudo cargar el usuario." onRetry={user.retry} />}
  {error && <InlineAlert variant="error"><span>{error}</span><Button onClick={() => { setError(null); refresh(); }}>Reintentar</Button></InlineAlert>}
  {data && <>
   <section aria-label="Roles asignados" className={card}><h2 className={heading}>Rol(es) asignado(s)</h2>
   <div className="flex flex-wrap gap-2">{data.user.roles.map(code => <Badge key={code} variant="brand">{data.roles.find(r => r.codigo === code)?.nombre ?? code}</Badge>)}</div>
   {roles.error && <ResourceError message="No se pudo cargar los roles." onRetry={roles.retry} />}<UserRoleChecklist catalog={data.roles} selected={data.user.roles} loading={roles.loading} error={roles.error ? "No se pudo cargar los roles." : null} onRetry={roles.retry} disabled={!canAssignRoles || pending || roles.error} onChange={codes => {
    if (!canAssignRoles || pending) return;
    const changed = data.roles.find(role => codes.includes(role.codigo) !== data.user.roles.includes(role.codigo));
    if (changed) void mutate(() => codes.includes(changed.codigo) ? assignUserRole(id, changed.id) : revokeUserRole(id, changed.id));
   }} /></section>
   <section aria-label="Permisos efectivos" className={card}><h2 className={heading}>Permisos efectivos</h2>
    {effective.error && <ResourceError message="No se pudo cargar los permisos efectivos." onRetry={effective.retry} />}
    {effective.loading && <p role="status">Cargando permisos efectivos…</p>}
    {!effective.error && !effective.loading && !data.effective.permisos.length && <p>Sin permisos efectivos.</p>}
    {groupPermissionOptions(data.effective.permisos.map(code => data.catalog.find(p => p.codigo === code) ?? { id: code, codigo: code, nombre: code, modulo: code.split(".")[0], descripcion: null })).map(([module, permissions]) => <div key={module}><h3 className="mb-2 text-sm font-semibold text-gray-600 dark:text-gray-300">{module}</h3><ul className="flex flex-wrap gap-2">{permissions.map(p => <li key={p.codigo}><Badge variant="brand">{p.nombre}</Badge></li>)}</ul></div>)}
   </section>
   <section aria-label="Excepciones individuales" className={card}><h2 className={heading}>Excepciones individuales</h2>
    <p>Estos cambios son excepciones sobre el rol y afectan solo a este usuario.</p>
    {!hasPermission(PERMISSIONS.usersAssignPermissions) && <InlineAlert>Solo lectura: necesitas identity.users.assign_permissions para editar excepciones individuales.</InlineAlert>}
    {exceptions.error && <ResourceError message="No se pudo cargar las excepciones." onRetry={exceptions.retry} />}
    {exceptions.loading && <p role="status">Cargando excepciones…</p>}
    {!exceptions.loading && !exceptions.error && <>
     <h3 className="text-sm font-semibold">Excepciones vigentes</h3>
     {!data.exceptions.length && <p>Sin excepciones individuales.</p>}
     <ul aria-label="Excepciones vigentes" className="space-y-3">{data.exceptions.map(exception => {
      const p = data.catalog.find(p => p.codigo === exception.permiso);
      return <li key={exception.permiso}>{p ? <div key={p.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-warning-300 bg-warning-50/50 p-3 dark:border-warning-500/30 dark:bg-warning-500/10"><span>{p.nombre}</span>
      {exception && <Switch aria-label={`Otorgar o revocar ${p.nombre}`} checked={exception.tipo === "otorgado"} disabled={!canAssign || pending || exceptions.loading || exceptions.error} onCheckedChange={checked => setConfirmation({ permission: p, tipo: checked ? "otorgado" : "revocado" })} />}
      {exception && <Badge variant={exception.tipo === "otorgado" ? "warning" : "error"}>Excepción sobre el rol: {exception.tipo === "otorgado" ? "Otorgado" : "Revocado"}</Badge>}
      <div role="group" aria-label={`Excepción ${p.nombre}`}>{(["otorgado", "revocado"] as const).map(tipo => <Button key={tipo} variant={exception?.tipo === tipo ? "default" : "outline"} aria-pressed={exception?.tipo === tipo} aria-label={`${tipo === "otorgado" ? "Otorgar" : "Revocar"} ${p.nombre}`} disabled={!canAssign || pending || exceptions.loading || exceptions.error} onClick={() => setConfirmation({ permission: p, tipo })}>{tipo === "otorgado" ? "Otorgar" : "Revocar"}</Button>)}</div>
      {exception && <Button variant="ghost" disabled={!canAssign || pending || exceptions.loading || exceptions.error} onClick={() => { void mutate(() => removeException(id, p.id)); }}>Quitar excepción {p.nombre}</Button>}
     </div> : <div className="rounded-lg border border-warning-300 bg-warning-50 p-3 dark:bg-warning-500/10"><span>{exception.permiso}</span> <Badge variant={exception.tipo === "otorgado" ? "warning" : "error"}>Excepción sobre el rol: {exception.tipo === "otorgado" ? "Otorgado" : "Revocado"}</Badge></div>}</li>;
     })}</ul>
    </>}
    <div className="space-y-3 border-t border-gray-200 pt-4 dark:border-gray-800">
     <h3 className="text-sm font-semibold">Agregar excepción</h3>
     <Input type="search" aria-label="Buscar permisos" placeholder="Buscar por nombre, código o módulo" value={search} onChange={e => setSearch(e.target.value)} />
     {!canViewCatalog && <InlineAlert>Necesitas identity.permissions.view para consultar el catálogo de permisos.</InlineAlert>}
     {catalog.error && <ResourceError message="No se pudo cargar el catálogo de permisos." onRetry={catalog.retry} />}
     {catalog.loading && <p role="status">Cargando catálogo…</p>}
     {data.catalog.filter(p => !data.exceptions.some(e => e.permiso === p.codigo) && `${p.nombre} ${p.codigo} ${p.modulo}`.toLowerCase().includes(search.toLowerCase())).map(p => <div key={p.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-gray-200 p-3 dark:border-gray-800">
      <span className="mr-auto">{p.nombre}<span className="block text-xs text-gray-500">{p.codigo}</span></span>
      {(["otorgado", "revocado"] as const).map(tipo => <Button key={tipo} variant="outline" aria-label={`${tipo === "otorgado" ? "Otorgar" : "Revocar"} ${p.nombre}`} disabled={!canAssign || pending || exceptions.loading || exceptions.error} onClick={() => setConfirmation({ permission: p, tipo })}>{tipo === "otorgado" ? "Otorgar" : "Revocar"}</Button>)}
     </div>)}
    </div>
   </section>
   <ConfirmDialog open={!!confirmation} onOpenChange={open => { if (!open && !pending) setConfirmation(null); }} title="Confirmar excepción individual" description={`Esto afecta solo a este usuario, no a su rol ${data.user.roles.map(code => data.roles.find(r => r.codigo === code)?.nombre ?? code).join(", ") || "Sin rol"}`} pending={pending} pendingLabel="Guardando…" onConfirm={() => { if (confirmation && canAssign) void mutate(() => setException(id, confirmation.permission.id, confirmation.tipo)); }} />
  </>}
 </div>;
}
