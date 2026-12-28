import { env } from "@/config/env";
import { createHttpClient, httpClient } from "@/lib/http/http-client";
import type { ProcessedFile, Regime, TableId } from "../types";

const PATH = "/statistics/administrative/sivigila-json";

export type ExportBody = {
  tabla: TableId;
  formato: "csv" | "xlsx";
  columnas: { id: string; type: "text" }[];
  filas: Record<string, string | number | boolean | null>[];
};

/** Raw JSON body (no multipart). The server processes it and keeps nothing. */
async function procesar(regime: Regime, file: File, signal?: AbortSignal) {
  const [{ authSession }, { tokenStore }] = await Promise.all([
    import("@/features/auth/session/session"),
    import("@/features/auth/session/token-store"),
  ]);
  const client = createHttpClient({
    baseUrl: env.apiBaseUrl,
    getAccessToken: tokenStore.getAccessToken,
    refreshSession: authSession.refresh,
    onForbidden: authSession.onForbidden,
    onActivity: authSession.onActivity,
    onServerActivity: authSession.onServerActivity,
    fetchImpl: (url, init) => {
      const headers = new Headers(init?.headers);
      headers.set("Content-Type", "application/json");
      return globalThis.fetch(url, { ...init, headers, body: file });
    },
  });
  const query = new URLSearchParams({ regimen: regime, nombre: file.name });
  return client.post<ProcessedFile>(`${PATH}/procesar?${query}`, { signal });
}

export const sivigilaJsonApi = {
  procesar,
  exportar: (body: ExportBody, signal: AbortSignal) =>
    httpClient.post<Blob>(`${PATH}/exportar`, { body, responseType: "blob", signal }),
};
