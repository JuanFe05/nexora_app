import { env } from "@/config/env";
import { createHttpClient, httpClient } from "@/lib/http/http-client";
import type { ExportColumn, ExportFormat } from "@/lib/table-export";
import type { ImportedFile, ImportStatus, Regime, ProcessedData, TableId } from "../types";

const PATH = "/statistics/administrative/sivigila-json";

/** Raw JSON body (no multipart), keeping the shared client's auth, refresh and error handling. */
async function upload(regime: Regime, file: File, signal?: AbortSignal) {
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
  return client.post<ImportedFile>(`${PATH}/${regime}?${new URLSearchParams({ nombre: file.name })}`, { signal });
}

export const sivigilaJsonApi = {
  fetchStatus: (signal?: AbortSignal) => httpClient.get<ImportStatus>(PATH, { signal }),
  fetchData: (signal?: AbortSignal) => httpClient.get<ProcessedData>(`${PATH}/datos`, { signal }),
  clear: (signal?: AbortSignal) => httpClient.delete<void>(PATH, { signal }),
  download: (table: TableId, columns: readonly ExportColumn[], format: ExportFormat, signal: AbortSignal) => {
    const params = new URLSearchParams({ tabla: table, formato: format });
    for (const column of columns) params.append("columnas", `${column.id}:${column.type}`);
    return httpClient.get<Blob>(`${PATH}/export?${params}`, { signal, responseType: "blob" });
  },
  upload,
};
