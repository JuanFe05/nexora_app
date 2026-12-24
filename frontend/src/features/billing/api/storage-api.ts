import { httpClient } from "@/lib/http/http-client";

export type StorageConfig = {
  nombre: string;
  ruta_raiz: string | null;
  recurso_compartido: string | null;
  carpeta_destino: string | null;
  /** disponible | desconectada | sin_permisos | credenciales | recurso_no_existe | carpeta_no_existe | sin_configurar | error */
  estado: string;
  disponible: boolean;
  mensaje: string;
  fecha_actualizacion: string | null;
  usuario_actualiza: string | null;
  carpeta_admisiones: string;
  patron_admisiones: string;
  carpeta_transacciones: string;
  patron_transacciones: string;
  /** Carpeta bajo cada empresa para los soportes reenviados (correcciones). */
  carpeta_correcciones: string;
};
/** Editable part of the configuration; saved in one operation. */
export type StorageInput = Pick<StorageConfig, "carpeta_admisiones" | "patron_admisiones" | "carpeta_transacciones" | "patron_transacciones" | "carpeta_correcciones"> & { ruta_raiz: string };
export type StorageValidation = { valida: boolean; mensaje: string; estado: string };
export type FolderEntry = { nombre: string; ruta: string };

export const getStorage = (signal?: AbortSignal) => httpClient.get<StorageConfig>("/billing/storage", { signal });
export const validateStorage = (body: StorageInput) => httpClient.post<StorageValidation>("/billing/storage/validate", { body });
export const saveStorage = (body: StorageInput) => httpClient.put<StorageConfig>("/billing/storage", { body });

/** Folders under `ruta` (or the authorized shares when omitted); the backend does the browsing. */
export async function browseFolders(ruta?: string, signal?: AbortSignal) {
  const query = ruta ? `?${new URLSearchParams({ ruta })}` : "";
  return (await httpClient.get<{ carpetas: FolderEntry[] }>(`/billing/storage/folders${query}`, { signal })).carpetas;
}
