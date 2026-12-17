import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { InlineAlert } from "@/components/shared/inline-alert";
import type { Role, PermissionOption } from "@/features/roles/types";
import type { UserException, ExceptionType } from "../api/user-access-api";
import { buildPermissionRows, type PermissionRow } from "./user-access-permission-model";
import { PermissionGroups, PermissionTable } from "./user-access-permission-groups";
export function AccessExceptionsTab({ roles, selected, exceptions, catalog, disabled, onChange }: { roles: Role[]; selected: string[]; exceptions: UserException[]; catalog: PermissionOption[]; disabled: boolean; onChange: (code: string, tipo: ExceptionType | null) => void }) {
 const rows = buildPermissionRows(selected, roles, catalog, exceptions);
 const configured = buildPermissionRows(selected, roles, [...catalog, ...exceptions.filter(e => !catalog.some(p => p.codigo === e.permiso)).map(e => ({ id: e.permiso, codigo: e.permiso, nombre: e.permiso, modulo: "", descripcion: null }))], exceptions).filter(r => r.exception);
 const action = (row: PermissionRow) => {
 const label = row.exception ? "Quitar excepción" : row.estado === "permitido" ? "Revocar mediante excepción" : "Otorgar mediante excepción";
 return <Button variant="outline" disabled={disabled || !catalog.some(p => p.codigo === row.codigo)} aria-label={label + " " + row.nombre} onClick={() => onChange(row.codigo, row.exception ? null : row.estado === "permitido" ? "revocado" : "otorgado")}>{label}</Button>;
 };
 return <div className="min-w-0 space-y-4"><p>Las excepciones individuales modifican los permisos heredados de los roles y afectan únicamente a este usuario</p>{disabled && <InlineAlert>Solo lectura: necesitas identity.users.assign_permissions e identity.permissions.view para editar excepciones.</InlineAlert>}<Card className="min-w-0"><h3 className="font-semibold">Excepciones configuradas</h3>{configured.length ? <PermissionTable rows={configured} configured action={action} /> : <p>Este usuario no tiene modificaciones individuales.</p>}</Card><Card className="min-w-0"><h3 className="font-semibold">Catálogo de permisos</h3><PermissionGroups rows={rows} action={action} searchModule /></Card></div>;
}
