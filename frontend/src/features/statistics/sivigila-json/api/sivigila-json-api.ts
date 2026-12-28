import { env } from "@/config/env";
import { createHttpClient, httpClient } from "@/lib/http/http-client";
import type { ImportedFile, ImportStatus, Regime } from "../types";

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
  upload,
};
