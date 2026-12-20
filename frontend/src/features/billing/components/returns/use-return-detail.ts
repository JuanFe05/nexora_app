import { useCallback, useEffect, useState } from "react";
import { downloadReturnFile, getReturn, getReturnHistory } from "../../api/returns-api";
import type { ReturnDetail } from "../../return-types";
import { errorMessage } from "../../sync-format";
import { useResourceSync } from "@/features/realtime/use-resource-sync";

/** Loads one return and its cycle history; `view` opens a stored version in a new tab. */
export function useReturnDetail(id: string | null) {
  const [detail, setDetail] = useState<ReturnDetail | null>(null);
  const [cycles, setCycles] = useState<ReturnDetail[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const reload = useCallback(async (silent = false) => {
    if (!id) return;
    if (!silent) setLoading(true);
    setError(null);
    try {
      setDetail(await getReturn(id));
    } catch (cause) {
      setError(errorMessage(cause, "No se pudo cargar la devolución."));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    setDetail(null);
    setCycles(null);
    void reload();
  }, [reload]);

  const loadHistory = useCallback(async () => {
    if (!id) return;
    try {
      setCycles(await getReturnHistory(id));
    } catch (cause) {
      setError(errorMessage(cause, "No se pudo cargar el historial."));
    }
  }, [id]);

  // An open detail follows backend changes made by other sessions: re-query it (and its
  // history when already shown) without a loading flash.
  const historyLoaded = cycles !== null;
  useResourceSync(id ? ["devoluciones"] : [], () => { void reload(true); if (historyLoaded) void loadHistory(); });

  const view = useCallback(async (versionId: string) => {
    if (!id) return;
    try {
      const blob = await downloadReturnFile(id, versionId);
      const url = URL.createObjectURL(blob);
      window.open(url, "_blank", "noopener");
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (cause) {
      setError(errorMessage(cause, "No se pudo abrir el archivo."));
    }
  }, [id]);

  return { detail, cycles, error, loading, reload, loadHistory, view };
}
