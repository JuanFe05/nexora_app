import { useRef, useState } from "react";
import type { Role } from "@/features/roles/types";
import { assignUserRole, revokeUserRole } from "../api/users-api";
import { setException, removeException, type UserException } from "../api/user-access-api";
import type { PermissionOption } from "@/features/roles/types";

type AccessRole = Pick<Role, "codigo" | "nombre" | "permisos" | "estado">;
export function computeEffectivePermissions(selected: string[], roles: AccessRole[], exceptions: UserException[]) {
 const inherited = new Map<string, string[]>();
 for (const role of roles.filter(r => r.estado === "activo" && selected.includes(r.codigo))) for (const code of role.permisos ?? []) inherited.set(code, [...(inherited.get(code) ?? []), `Rol ${role.nombre}`]);
 const codes = new Set([...inherited.keys(), ...exceptions.map(e => e.permiso)]);
 return [...codes].sort().map(codigo => {
 const individual = exceptions.filter(e => e.permiso === codigo);
 return { codigo, permitido: !individual.some(e => e.tipo === "revocado") && (inherited.has(codigo) || individual.some(e => e.tipo === "otorgado")), origen: individual.length ? "Excepción individual" : inherited.get(codigo)!.join(", ") };
 });
}
export function useUserAccessDraft(id: string, initialRoles: string[], initialExceptions: UserException[]) {
 const [selected, setSelected] = useState(initialRoles);
 const [exceptions, setExceptions] = useState(initialExceptions);
 const baseline = useRef({ roles: [...initialRoles], exceptions: [...initialExceptions] });
 const [pending, setPending] = useState(false);
 const [error, setError] = useState<string | null>(null);
 const [loaded, setLoaded] = useState({ roles: [...initialRoles], exceptions: [...initialExceptions] });
 const lock = useRef(false);
 const applied = useRef<string[]>([]);
 const dirty = selected.some(c => !loaded.roles.includes(c)) || loaded.roles.some(c => !selected.includes(c)) || exceptions.some(e => !loaded.exceptions.some(b => b.permiso === e.permiso && b.tipo === e.tipo)) || loaded.exceptions.some(e => !exceptions.some(b => b.permiso === e.permiso && b.tipo === e.tipo));
 async function save(roles: Role[], catalog: PermissionOption[], canRoles: boolean, canExceptions: boolean) {
 if (lock.current) return false;
 lock.current = true; setPending(true); setError(null);
 try {
 const current = baseline.current;
 if (canRoles) {
 for (const role of roles.filter(r => selected.includes(r.codigo) && !current.roles.includes(r.codigo))) { await assignUserRole(id, role.id); current.roles.push(role.codigo); applied.current.push(`asignar ${role.nombre}`); }
 for (const role of roles.filter(r => !selected.includes(r.codigo) && current.roles.includes(r.codigo))) { await revokeUserRole(id, role.id); current.roles = current.roles.filter(c => c !== role.codigo); applied.current.push(`revocar ${role.nombre}`); }
 }
 if (canExceptions) {
 for (const code of new Set([...current.exceptions.map(e => e.permiso), ...exceptions.map(e => e.permiso)])) {
 const next = exceptions.find(e => e.permiso === code); const previous = current.exceptions.find(e => e.permiso === code);
 if (next?.tipo === previous?.tipo) continue;
 const permission = catalog.find(p => p.codigo === code);
 if (!permission) throw new Error(`No se encontró el permiso ${code} en el catálogo.`);
 if (next) await setException(id, permission.id, next.tipo); else await removeException(id, permission.id);
 current.exceptions = current.exceptions.filter(e => e.permiso !== code); if (next) current.exceptions.push(next);
 applied.current.push(code);
 }
 }
 return true;
 } catch { setError(`No se pudieron guardar todos los cambios. Reintenta; los pasos completados no se repetirán.${applied.current.length ? ` Cambios ya aplicados: ${applied.current.join(", ")}.` : ""}`); return false; }
 finally { lock.current = false; setPending(false); setLoaded({ roles: [...baseline.current.roles], exceptions: [...baseline.current.exceptions] }); }
 }
 return { selected, setSelected, exceptions, setExceptions, dirty, pending, error, save };
}
