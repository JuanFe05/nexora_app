import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { InlineAlert } from "@/components/shared/inline-alert";
import type { Role } from "@/features/roles/types";
export function AccessRolesTab({ roles, selected, onChange, disabled }: { roles: Role[]; selected: string[]; onChange: (codes: string[]) => void; disabled: boolean }) {
 return <div className="space-y-4">{disabled && <InlineAlert>Solo lectura: necesitas identity.users.assign_roles e identity.roles.view para editar roles.</InlineAlert>}<div className="flex flex-wrap gap-2">{selected.map(code => <Badge key={code} variant="brand">{roles.find(r => r.codigo === code)?.nombre ?? code}</Badge>)}</div><div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">{roles.map(role => <label key={role.id} className={`flex cursor-pointer items-center gap-3 rounded-xl border p-4 transition-colors has-focus-visible:ring-3 has-focus-visible:ring-brand-500/30 ${selected.includes(role.codigo) ? "border-brand-500 bg-brand-50 dark:bg-brand-500/10" : "border-gray-200 hover:border-brand-400 dark:border-gray-700"}`}><Checkbox aria-label={role.nombre} disabled={disabled} checked={selected.includes(role.codigo)} onCheckedChange={checked => onChange(checked ? [...selected, role.codigo] : selected.filter(c => c !== role.codigo))} /><span>{role.nombre}</span></label>)}</div></div>;
}
