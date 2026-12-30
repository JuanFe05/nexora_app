import { useAuth } from "@/features/auth/use-auth";
import { PERMISSIONS } from "@/features/auth/permissions";

/** Mirrors the backend: a COOR_ASESORES without billing-side permissions. */
function useIsAdvisorCoordinator() {
  const { roles, hasPermission } = useAuth();
  if (!roles?.includes("COOR_ASESORES")) return false;
  return ![PERMISSIONS.facturacionDevolucionesCrear, PERMISSIONS.facturacionDevolucionesPreauditar, PERMISSIONS.facturacionDevolucionesGestionar]
    .some(permission => hasPermission(permission));
}

/** Missing roles preserve compatibility with sessions that do not supply them. */
export function useCanSeeCreator() {
  const { roles } = useAuth();
  const coordinator = useIsAdvisorCoordinator();
  return !roles?.includes("AUX_ASESORES") && !coordinator;
}

export function useCanTrace() {
  const { hasPermission } = useAuth();
  const coordinator = useIsAdvisorCoordinator();
  return hasPermission(PERMISSIONS.facturacionDevolucionesTrazabilidad) && !coordinator;
}
