import { useEffect } from "react";
import { useRealtime } from "../realtime/use-realtime";

/** Refresh persisted Radicador data without changing the catalog's applied query or layout. */
export function useSupportDeliveryRefresh(slug: string, reload: () => void) {
  const { subscribe } = useRealtime();
  const kind = slug === "admisiones" ? "ADMISION" : slug === "transacciones" ? "TRANSACCION" : null;
  useEffect(() => {
    if (!kind) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = subscribe(["support.delivered", "resync"], event => {
      if (event.type !== "resync") {
        const data = event.data;
        if (!data || typeof data !== "object" || !("tipo_registro" in data) || data.tipo_registro !== kind) return;
      }
      clearTimeout(timer);
      timer = setTimeout(reload, 300);
    });
    return () => { unsubscribe(); clearTimeout(timer); };
  }, [kind, subscribe, reload]);
}
