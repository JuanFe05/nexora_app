import type { Role, PermissionOption } from "@/features/roles/types";
import type { UserException } from "../api/user-access-api";
import { buildPermissionRows } from "./user-access-permission-model";
import { PermissionGroups } from "./user-access-permission-groups";
export function AccessEffectiveTab({ roles, selected, exceptions, catalog }: { roles: Role[]; selected: string[]; exceptions: UserException[]; catalog: PermissionOption[] }) {
 return <PermissionGroups rows={buildPermissionRows(selected, roles, catalog, exceptions)} />;
}
