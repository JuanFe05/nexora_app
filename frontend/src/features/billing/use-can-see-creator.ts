import { useAuth } from "@/features/auth/use-auth";

/** Missing roles preserve compatibility with sessions that do not supply them. */
export function useCanSeeCreator() {
  const { roles } = useAuth();
  return !roles?.includes("AUX_ASESORES");
}
