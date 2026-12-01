import { useCallback, useContext, useEffect } from "react";
import { ToastContext } from "./toast-context";

/** Devuelve una función que muestra un error como alerta; no hace nada fuera de `ToastProvider`. */
export function useNotifyError() {
  const api = useContext(ToastContext);
  return useCallback((message: string, title?: string) => { api?.error(message, title ? { title } : undefined); }, [api]);
}

/** Muestra una alerta de error cada vez que cambia el mensaje (los repetidos visibles se deduplican en el proveedor). */
export function useErrorToast(message: string | null | undefined, title?: string) {
  const notify = useNotifyError();
  useEffect(() => {
    if (message) notify(message, title);
  }, [message, title, notify]);
}
