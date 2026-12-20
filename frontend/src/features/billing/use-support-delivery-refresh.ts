import { useResourceSync } from "../realtime/use-resource-sync";
/** Compatibility wrapper for Radicador consumers; synchronization lives in the central hook. */
export function useSupportDeliveryRefresh(slug: string, reload: () => void) {
  const kind = slug === "admisiones" ? "ADMISION" : slug === "transacciones" ? "TRANSACCION" : null;
  useResourceSync(kind ? [`radicador:${kind}`] : [], reload);
}
