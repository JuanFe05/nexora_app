import { httpClient } from "@/lib/http/http-client";

export type StorageConfig = {
  nombre: string;
  ruta_raiz: string | null;
  recurso_compartido: string | null;
  carpeta_destino: string | null;
  recursos_autorizados: boolean;
  disponible: boolean;
  mensaje: string;
  fecha_actualizacion: string | null;
  usuario_actualiza: string | null;
};
export type StorageValidation = { valida: boolean; mensaje: string };
export type FolderEntry = { nombre: string; ruta: string };

export const getStorage = (signal?: AbortSignal) => httpClient.get<StorageConfig>("/billing/storage", { signal });
export const validateStorage = (ruta_raiz: string) => httpClient.post<StorageValidation>("/billing/storage/validate", { body: { ruta_raiz } });
export const saveStorage = (ruta_raiz: string) => httpClient.put<StorageConfig>("/billing/storage", { body: { ruta_raiz } });

/** Folders under `ruta` (or the authorized shares when omitted); the backend does the browsing. */
export async function browseFolders(ruta?: string, signal?: AbortSignal) {
  const query = ruta ? `?${new URLSearchParams({ ruta })}` : "";
  return (await httpClient.get<{ carpetas: FolderEntry[] }>(`/billing/storage/folders${query}`, { signal })).carpetas;
}
