import { useEffect, useState } from "react";
import { loadPermissionOptions } from "@/features/roles/api/permission-options";
import { groupPermissionOptions } from "@/features/roles/components/permission-grid";
import type { PermissionOption } from "@/features/roles/types";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { InlineAlert } from "@/components/shared/inline-alert";
import { useToast } from "@/components/shared/toast/use-toast";
import { PERMISSIONS } from "@/features/auth/permissions";
import { useAuth } from "@/features/auth/use-auth";
import { PermissionDeleteDialog } from "../components/permission-delete-dialog";
import { PermissionFormDialog } from "../components/permission-drawer";
import type { Permission } from "../types";
export default function PermissionCatalogPage() {
 const [items, setItems] = useState<PermissionOption[]>([]);
 const [loading, setLoading] = useState(true);
 const [error, setError] = useState(false);
 const [revision, setRevision] = useState(0);
 const [search, setSearch] = useState("");
 const { hasPermission } = useAuth();
 const toast = useToast();
 const canCreate = hasPermission(PERMISSIONS.permissionsCreate);
 const canUpdate = hasPermission(PERMISSIONS.permissionsUpdate);
 const canDelete = hasPermission(PERMISSIONS.permissionsDelete);
 const [form, setForm] = useState<{ permission?: Permission } | null>(null);
 const [deleting, setDeleting] = useState<Permission | null>(null);
 const reload = () => { setLoading(true); setError(false); setRevision(n => n + 1); };
 useEffect(() => {
  const controller = new AbortController();
  loadPermissionOptions(controller.signal).then(data => { if (!controller.signal.aborted) { setItems(data); setLoading(false); } }).catch(() => { if (!controller.signal.aborted) { setError(true); setLoading(false); } });
  return () => controller.abort();
 }, [revision]);
 return <div className="space-y-6"><div className="flex items-center justify-between gap-4"><h1 className="text-2xl font-semibold">Catálogo de Permisos</h1>{canCreate && <Button onClick={() => setForm({})}>Nuevo permiso</Button>}</div>
 <Input type="search" aria-label="Buscar permisos" placeholder="Buscar por código, nombre o módulo" value={search} onChange={e => setSearch(e.target.value)} />
 {loading ? <p role="status">Cargando permisos…</p> : error ? <InlineAlert variant="error">No se pudo cargar el catálogo de permisos.<Button onClick={() => { setError(false); setLoading(true); setRevision(n => n + 1); }}>Reintentar</Button></InlineAlert> : <>
 {groupPermissionOptions(items.filter(p => `${p.nombre} ${p.codigo} ${p.modulo}`.toLowerCase().includes(search.toLowerCase()))).map(([module, permissions]) => <section key={module} className="rounded-xl border border-gray-200 p-4 dark:border-gray-800"><h2 className="font-semibold">{module}</h2><ul className="space-y-3">{permissions.map(p => <li key={p.id}><p>{p.nombre}</p><code className="text-xs">{p.codigo}</code>{p.descripcion && <p>{p.descripcion}</p>}{canUpdate && <Button aria-label={`Editar permiso ${p.nombre}`} onClick={() => setForm({ permission: p })}>Editar</Button>}{canDelete && <Button aria-label={`Eliminar permiso ${p.nombre}`} onClick={() => setDeleting(p)}>Eliminar</Button>}</li>)}</ul></section>)}
 {!items.length && <p>No hay permisos en el catálogo.</p>}
 </>}
 {form && (form.permission ? canUpdate : canCreate) && <PermissionFormDialog permission={form.permission} onClose={() => setForm(null)} onSaved={(message, changed) => { setForm(null); if (changed) { toast.success(message); reload(); } else toast.info(message); }} />}
 {deleting && canDelete && <PermissionDeleteDialog permission={deleting} onClose={() => setDeleting(null)} onDeleted={() => { setDeleting(null); toast.success("Permiso eliminado correctamente."); reload(); }} />}
 </div>;
}
