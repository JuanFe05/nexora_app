import type { Role, PermissionOption } from "@/features/roles/types";
import type { UserException, ExceptionType } from "../api/user-access-api";
export type PermissionRow = { nombre: string; codigo: string; modulo: string; origen: string; estado: "permitido" | "denegado"; inherited: boolean; exception?: ExceptionType };
export function buildPermissionRows(selected: string[], roles: Pick<Role, "codigo" | "nombre" | "estado" | "permisos">[], catalog: PermissionOption[], exceptions: UserException[]): PermissionRow[] {
 return [...new Map(catalog.map(p => [p.codigo, p])).values()].map(p => {
  const names = [...new Set(roles.filter(r => r.estado === "activo" && selected.includes(r.codigo) && r.permisos.includes(p.codigo)).map(r => r.nombre))];
  const individual = exceptions.filter(e => e.permiso === p.codigo);
  const exception = individual.some(e => e.tipo === "revocado") ? "revocado" : individual.some(e => e.tipo === "otorgado") ? "otorgado" : undefined;
  return { nombre: p.nombre, codigo: p.codigo, modulo: p.modulo || p.codigo.split(".")[0], inherited: !!names.length, ...(exception ? { exception } : {}), origen: exception ? `Excepción: ${exception}` : `Rol: ${names.join(", ") || "Sin rol"}`, estado: exception === "revocado" ? "denegado" : exception === "otorgado" || names.length ? "permitido" : "denegado" };
 });
}
