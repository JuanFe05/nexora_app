import { Badge } from "@/components/ui/badge";
import { UserRoleChecklist } from "./user-role-checklist";
import { InlineAlert } from "@/components/shared/inline-alert";
import type { Role } from "@/features/roles/types";
export function AccessRolesTab({ roles, selected, onChange, disabled }: { roles: Role[]; selected: string[]; onChange: (codes: string[]) => void; disabled: boolean }) {
 return <div className="space-y-4">{disabled && <InlineAlert>Solo lectura: necesitas identity.users.assign_roles e identity.roles.view para editar roles.</InlineAlert>}<div className="flex flex-wrap gap-2">{selected.map(code => <Badge key={code} variant="brand">{roles.find(r => r.codigo === code)?.nombre ?? code}</Badge>)}</div><UserRoleChecklist catalog={roles} selected={selected} onChange={onChange} disabled={disabled} loading={false} error={null} onRetry={() => undefined} /></div>;
}
