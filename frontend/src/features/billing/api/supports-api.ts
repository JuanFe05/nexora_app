import { env } from "@/config/env";
import { createHttpClient, httpClient } from "@/lib/http/http-client";
import type { RecordKind, SupportRecord, SupportTypeCode } from "../support-types";

const base = "/billing/supports";

export function searchSupportRecord(kind: RecordKind, number: string, signal?: AbortSignal) {
  const params = new URLSearchParams({ tipo: kind, numero: number.trim() });
  return httpClient.get<SupportRecord>(`${base}/search?${params}`, { signal });
}

export function getSupportRecord(kind: RecordKind, id: string, signal?: AbortSignal) {
  return httpClient.get<SupportRecord>(`${base}/${kind}/${id}`, { signal });
}

/** Raw PDF body (no multipart), keeping the shared client's auth, refresh and error handling. */
export async function uploadSupport(kind: RecordKind, recordId: string, type: SupportTypeCode, file: File, signal?: AbortSignal) {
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
      headers.set("Content-Type", "application/pdf");
      return globalThis.fetch(url, { ...init, headers, body: file });
    },
  });
  // `entregar=false`: the record is closed once, after the whole batch (see deliverSupports).
  const params = new URLSearchParams({ soporte: type, nombre: file.name, entregar: "false" });
  return client.post<{ id: string; nombre_archivo: string }>(`${base}/${kind}/${recordId}/files?${params}`, { signal });
}

/** Closes a batch: the backend marks the record delivered once supports are stored. */
export function deliverSupports(kind: RecordKind, recordId: string) {
  return httpClient.post<void>(`${base}/${kind}/${recordId}/deliver`);
}

export function downloadSupport(kind: RecordKind, recordId: string, supportId: string) {
  return httpClient.getBlob(`${base}/${kind}/${recordId}/files/${supportId}`);
}

export function deleteSupport(kind: RecordKind, recordId: string, supportId: string) {
  return httpClient.delete<void>(`${base}/${kind}/${recordId}/files/${supportId}`);
}
