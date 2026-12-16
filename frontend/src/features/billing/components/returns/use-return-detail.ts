import { useCallback, useEffect, useState } from "react";
import { downloadReturnFile, getReturn, getReturnHistory } from "../../api/returns-api";
import type { ReturnDetail } from "../../return-types";
import { errorMessage } from "../../sync-format";

/** Loads one return and its cycle history; `view` opens a stored version in a new tab. */
export function useReturnDetail(id: string | null) {
  const [detail, setDetail] = useState<ReturnDetail | null>(null);
  const [cycles, setCycles] = useState<ReturnDetail[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const reload = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      setDetail(await getReturn(id));
    } catch (cause) {
      setError(errorMessage(cause, "No se pudo cargar la devolución."));
    } finally {
      setLoading(false);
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
