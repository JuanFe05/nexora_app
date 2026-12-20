import { useEffect, useState } from "react";
import { useResourceSync } from "../realtime/use-resource-sync";
import { getAllCatalogItems } from "./api/billing-api";
import type { StateOption } from "./components/state-select";

export type BillingStates = { origen: StateOption[] | null; gestion: StateOption[] | null };

type ManagementState = StateOption & { activo: boolean };

/**
 * Options for the Estado de origen and Estado de gestión selectors, read from the system catalogs.
 * Only active management states are offered; a failed load keeps both selectors disabled.
 */
export function useBillingStateOptions(enabled: boolean): BillingStates {
  const [states, setStates] = useState<BillingStates>({ origen: null, gestion: null });

  const [revision, setRevision] = useState(0);
  useResourceSync(enabled ? ["catalogo:estados-gestion", "catalogo:estados-origen"] : [], () => setRevision(r => r + 1));
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    Promise.all([
      getAllCatalogItems<StateOption>("estados-origen", controller.signal),
      getAllCatalogItems<ManagementState>("estados-gestion", controller.signal),
    ])
      .then(([origen, gestion]) => {
        setStates({ origen, gestion: gestion.filter((state) => state.activo) });
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [enabled, revision]);

  return states;
}
