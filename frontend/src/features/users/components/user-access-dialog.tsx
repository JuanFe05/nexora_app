import { useEffect, useState, type ReactNode } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsPanel } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { InlineAlert } from "@/components/shared/inline-alert";
import { StatusBadge } from "@/components/shared/status-badge";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Save, ShieldCheck } from "lucide-react";
import { useAuth } from "@/features/auth/use-auth";
import { PERMISSIONS as P } from "@/features/auth/permissions";
import { loadPermissionOptions } from "@/features/roles/api/permission-options";
import type { Role } from "@/features/roles/types";
import { loadRoleOptions } from "../api/role-options";
import { getUser, getExceptions, type UserException, type ExceptionType } from "../api/user-access-api";
import type { User } from "../types";
import { useUserAccessDraft } from "../hooks/use-user-access-draft";
import { AccessRolesTab, AccessEffectiveTab, AccessExceptionsTab } from "./user-access-tabs";
function useAccessResource<T>(loader: (signal: AbortSignal) => Promise<T>, key: string) {
 const [value, setValue] = useState<T | null>(null); const [loading, setLoading] = useState(true); const [error, setError] = useState(false); const [revision, setRevision] = useState(0);
 useEffect(() => { const controller = new AbortController(); setLoading(true); setError(false); loader(controller.signal).then(v => { if (!controller.signal.aborted) setValue(v); }).catch(() => { if (!controller.signal.aborted) setError(true); }).finally(() => { if (!controller.signal.aborted) setLoading(false); }); return () => controller.abort();
 // Resource identity is explicit; loaders capture only this key.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 }, [key, revision]);
 return { value, loading, error, retry: () => setRevision(n => n + 1) };
}
function ResourceState({ resource, label, children }: { resource: { loading: boolean; error: boolean; retry: () => void }; label: string; children?: ReactNode }) {
 return resource.loading ? <div className="flex items-center gap-2"><Spinner aria-label={`Cargando ${label}`} />Cargando {label}…</div> : resource.error ? <InlineAlert variant="error">No se pudo cargar {label}. <Button variant="outline" onClick={resource.retry}>Reintentar {label}</Button></InlineAlert> : children;
}
export function UserAccessDialog({ user, onClose, onSaved }: { user: User; onClose: () => void; onSaved: () => void }) {
 const { hasPermission } = useAuth();
 const [tab, setTab] = useState<string | number | null>("roles");
 const viewRoles = hasPermission(P.rolesView); const viewCatalog = hasPermission(P.permissionsView);
 const account = useAccessResource(signal => getUser(user.id, signal), user.id);
 const roles = useAccessResource(signal => viewRoles ? loadRoleOptions(signal) as Promise<Role[]> : Promise.resolve([] as Role[]), `${user.id}:${viewRoles}`);
 const catalog = useAccessResource(signal => viewCatalog ? loadPermissionOptions(signal) : Promise.resolve([]), `${user.id}:${viewCatalog}`);
 const exceptions = useAccessResource(signal => getExceptions(user.id, signal), user.id);
 return <AccessEditor key={`${!!account.value}:${!!exceptions.value}`} user={account.value ?? user} initialExceptions={exceptions.value ?? []} tab={tab} onTabChange={setTab} account={account} exceptionResource={exceptions} roles={roles} catalog={catalog} canRoles={viewRoles && hasPermission(P.usersAssignRoles)} canExceptions={viewCatalog && hasPermission(P.usersAssignPermissions)} onClose={onClose} onSaved={onSaved} />;
}
function AccessEditor({ user, initialExceptions, tab, onTabChange, account, exceptionResource, roles, catalog, canRoles, canExceptions, onClose, onSaved }: { user: User; initialExceptions: UserException[]; tab: string | number | null; onTabChange: (value: string | number | null) => void; account: ReturnType<typeof useAccessResource<User>>; exceptionResource: ReturnType<typeof useAccessResource<UserException[]>>; roles: ReturnType<typeof useAccessResource<Role[]>>; catalog: ReturnType<typeof useAccessResource<Awaited<ReturnType<typeof loadPermissionOptions>>>>; canRoles: boolean; canExceptions: boolean; onClose: () => void; onSaved: () => void }) {
 const draft = useUserAccessDraft(user.id, user.roles, initialExceptions);
 const [discard, setDiscard] = useState(false);
 const [confirmation, setConfirmation] = useState<{ code: string; tipo: ExceptionType | null } | null>(null);
 const close = () => { if (!draft.pending) { if (draft.dirty) setDiscard(true); else onClose(); } };
 const roleData = roles.value ?? []; const permissionData = catalog.value ?? [];
 const unavailable = account.loading || account.error || exceptionResource.loading || exceptionResource.error;
 const blocked = unavailable || roles.loading || roles.error || catalog.loading || catalog.error;
 return <Dialog open onOpenChange={open => { if (!open) close(); }}><DialogContent className="max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden sm:max-w-[1100px]" aria-busy={draft.pending}><DialogHeader><div className="flex items-center gap-3 pr-8"><div className="rounded-xl bg-brand-50 p-3 text-brand-500 dark:bg-brand-500/10"><ShieldCheck aria-hidden="true" /></div><div><DialogTitle>Accesos de usuario</DialogTitle><div className="mt-1 flex flex-wrap items-center gap-2">{user.nombre_usuario} · {[user.primer_nombre, user.segundo_nombre, user.primer_apellido, user.segundo_apellido].filter(Boolean).join(" ")} · <StatusBadge estado={user.estado} /></div></div></div><DialogDescription>Administra los roles, permisos efectivos y excepciones de esta cuenta</DialogDescription></DialogHeader><div className="min-h-0 overflow-y-auto"><Tabs value={tab} onValueChange={onTabChange}><TabsList><TabsTrigger value="roles">Roles</TabsTrigger><TabsTrigger value="effective">Permisos efectivos</TabsTrigger><TabsTrigger value="exceptions">Excepciones</TabsTrigger></TabsList><TabsPanel value="roles"><ResourceState resource={account} label="usuario" /><ResourceState resource={roles} label="roles"><AccessRolesTab roles={roleData} selected={draft.selected} onChange={draft.setSelected} disabled={!canRoles || draft.pending || unavailable} /></ResourceState></TabsPanel><TabsPanel value="effective"><ResourceState resource={roles} label="roles"><ResourceState resource={catalog} label="catálogo de permisos"><ResourceState resource={account} label="usuario"><ResourceState resource={exceptionResource} label="excepciones"><AccessEffectiveTab roles={roleData} selected={draft.selected} exceptions={draft.exceptions} catalog={permissionData} /></ResourceState></ResourceState></ResourceState></ResourceState></TabsPanel><TabsPanel value="exceptions"><ResourceState resource={exceptionResource} label="excepciones" /><ResourceState resource={catalog} label="catálogo de permisos" /><AccessExceptionsTab exceptions={draft.exceptions} catalog={permissionData} disabled={!canExceptions || draft.pending || unavailable || catalog.loading || catalog.error} onChange={(code, tipo) => setConfirmation({ code, tipo })} /></TabsPanel></Tabs></div><DialogFooter className="border-t border-gray-200 dark:border-gray-800"><div className="mr-auto">{draft.error && <InlineAlert variant="error">{draft.error}</InlineAlert>}</div><Button variant="outline" disabled={draft.pending} onClick={close}>Cancelar</Button><Button disabled={!draft.dirty || draft.pending || blocked} onClick={() => { void draft.save(roleData, permissionData, canRoles, canExceptions).then(ok => { if (ok) onSaved(); }); }}>{draft.pending ? <Spinner aria-label="Guardando" /> : <Save aria-hidden="true" className="size-5" />}{draft.pending ? "Guardando…" : "Guardar cambios"}</Button></DialogFooter><ConfirmDialog open={discard} onOpenChange={setDiscard} title="Descartar cambios" description="¿Deseas descartar los cambios pendientes? Los cambios ya guardados no se revierten." confirmLabel="Descartar cambios" onConfirm={onClose} /><ConfirmDialog open={!!confirmation} onOpenChange={open => { if (!open) setConfirmation(null); }} title="Confirmar excepción individual" description={`Esto afecta solo a este usuario, no a su rol ${draft.selected.map(code => roleData.find(r => r.codigo === code)?.nombre ?? code).join(", ") || "Sin rol"}`} onConfirm={() => { if (confirmation) { draft.setExceptions(current => [...current.filter(e => e.permiso !== confirmation.code), ...(confirmation.tipo ? [{ permiso: confirmation.code, tipo: confirmation.tipo }] : [])]); setConfirmation(null); } }} /></DialogContent></Dialog>;
}
