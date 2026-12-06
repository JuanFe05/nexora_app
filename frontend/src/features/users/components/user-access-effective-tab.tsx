import { Badge } from "@/components/ui/badge";
import { ShieldCheck } from "lucide-react";
import type { Role, PermissionOption } from "@/features/roles/types";
import type { UserException } from "../api/user-access-api";
import { computeEffectivePermissions } from "../hooks/use-user-access-draft";
export function AccessEffectiveTab({ roles, selected, exceptions, catalog }: { roles: Role[]; selected: string[]; exceptions: UserException[]; catalog: PermissionOption[] }) {
 const permissions = computeEffectivePermissions(selected, roles, exceptions);
 const modules = [...new Set(permissions.map(p => catalog.find(c => c.codigo === p.codigo)?.modulo ?? p.codigo.split(".")[0]))];
 return <div className="space-y-5">{!permissions.length && <p>Sin permisos efectivos.</p>}{modules.map(module => <section key={module}><h3 className="mb-3 flex items-center gap-2 font-semibold"><ShieldCheck aria-hidden="true" className="size-5" />{module}</h3><ul className="space-y-2">{permissions.filter(p => (catalog.find(c => c.codigo === p.codigo)?.modulo ?? p.codigo.split(".")[0]) === module).map(p => <li key={p.codigo} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 p-3 dark:border-gray-700"><div><p>{catalog.find(c => c.codigo === p.codigo)?.nombre ?? p.codigo}</p><p className="text-xs text-gray-500">{p.codigo}</p><p className="text-xs">{p.origen}</p></div><Badge variant={p.permitido ? "success" : "error"}>{p.permitido ? "Permitido" : "Denegado"}</Badge></li>)}</ul></section>)}</div>;
}
