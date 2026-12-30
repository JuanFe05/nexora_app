import { env } from "@/config/env";
import { createHttpClient, httpClient } from "@/lib/http/http-client";
import type { RecordKind } from "../support-types";
import type {
  AppNotification, ReturnDetail, ReturnFilters, ReturnLookup, ReturnPage, ReturnReason,
} from "../return-types";

const base = "/billing/returns";

export function approve(id: string) { return httpClient.post(`${base}/${id}/approve`); }
export function cancel(id: string, body: { observacion: string }) { return httpClient.post(`${base}/${id}/cancel`, { body }); }
export function editReview(id: string, body: { motivos?: string[]; observacion?: string }) { return httpClient.patch(`${base}/${id}/review`, { body }); }

export function getReturnCounts(signal?: AbortSignal) {
  return httpClient.get<import("../return-types").ReturnCounts>(`${base}/counts`, { signal });
}

export function listReturnAdvisors(signal?: AbortSignal) {
  return httpClient.get<import("../return-types").ReturnAdvisor[]>(`${base}/advisors`, { signal });
}

export function lookupReturnRecord(kind: RecordKind, number: string, signal?: AbortSignal) {
  const params = new URLSearchParams({ tipo: kind, numero: number.trim() });
  return httpClient.get<ReturnLookup>(`${base}/lookup?${params}`, { signal });
}

export function listReturnReasons(signal?: AbortSignal) {
  return httpClient.get<ReturnReason[]>(`${base}/reasons`, { signal });
}

export function createReturn(body: {
  tipo: RecordKind; id_registro: string; motivos: string[]; observacion: string;
}) {
  return httpClient.post<{ id: string }>(base, { body });
}

export function listReturns(filters: ReturnFilters, signal?: AbortSignal) {
  const params = new URLSearchParams({ vista: filters.vista });
  (["tipo", "numero", "estado", "asesor", "desde", "hasta"] as const).forEach((key) => {
    const value = filters[key];
    if (value) params.set(key, value);
  });
  params.set("limit", String(filters.limit ?? 10));
  params.set("offset", String(filters.offset ?? 0));
  return httpClient.get<ReturnPage>(`${base}?${params}`, { signal });
}

export function listAssignableAdvisors(signal?: AbortSignal) {
  return httpClient.get<import("../return-types").ReturnAdvisor[]>(`${base}/assignable-advisors`, { signal });
}

/** Coordinator reassignment; `visible` is false once the return leaves their scope. */
export function reassignReturn(id: string, id_asesor: string) {
  return httpClient.put<{ visible: boolean }>(`${base}/${id}/assignee`, { body: { id_asesor } });
}

export function updateReturn(id: string, body: import("../return-types").UpdateReturnInput) {
  return httpClient.patch<{id: string; estado: import("../return-types").ReturnStatus; ciclo: number}>(`${base}/${id}`, { body });
}

export function getReturn(id: string, signal?: AbortSignal) {
  return httpClient.get<ReturnDetail>(`${base}/${id}`, { signal });
}

export function getReturnHistory(id: string, signal?: AbortSignal) {
  return httpClient.get<ReturnDetail[]>(`${base}/${id}/history`, { signal });
}

export function downloadReturnOriginalFile(returnId: string, supportId: string) {
  return httpClient.getBlob(`${base}/${returnId}/original-files/${supportId}`);
}

export function downloadReturnFolderFile(returnId: string, name: string) {
  return httpClient.getBlob(`${base}/${returnId}/folder-files/${encodeURIComponent(name)}`);
}

export function downloadReturnFile(returnId: string, versionId: string) {
  return httpClient.getBlob(`${base}/${returnId}/files/${versionId}`);
}

/** Raw PDF body (no multipart), like the support delivery upload; keeps auth, refresh and errors. */
export function uploadCorrection(returnId: string, documentId: string, file: File, signal?: AbortSignal) {
  return uploadPdf(`${base}/${returnId}/documents/${documentId}/file`, new URLSearchParams({nombre: file.name}), file, signal);
}

export function uploadReturnCorrection(returnId: string, supportType: string, file: File, consecutivo?: number, signal?: AbortSignal) {
  const params = new URLSearchParams({ soporte: supportType, nombre: file.name });
  if (supportType === "OTROS") params.set("consecutivo", String(consecutivo ?? 1));
  return uploadPdf(`${base}/${returnId}/files`, params, file, signal);
}

async function uploadPdf(path: string, params: URLSearchParams, file: File, signal?: AbortSignal) {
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
  return client.post<{ id: string; version: number }>(`${path}?${params}`, { signal });
}

export function startReturnManagement(id: string) {
  return httpClient.post<{ id: string; estado: string }>(`${base}/${id}/start-management`);
}

export function resendReturn(id: string) {
  return httpClient.post<{ id: string; estado: string }>(`${base}/${id}/resend`);
}

export function acceptReturn(id: string) {
  return httpClient.post<{ id: string; estado: string }>(`${base}/${id}/accept`);
}

export function newReturn(id: string, body: {
  motivos: string[]; observacion: string;
}) {
  return httpClient.post<{ id: string; estado: string }>(`${base}/${id}/new-return`, { body });
}

export function listNotifications(signal?: AbortSignal) {
  return httpClient.get<{ no_leidas: number; items: AppNotification[] }>("/notifications", { signal });
}

export function markNotificationRead(id: string) {
  return httpClient.post<void>(`/notifications/${id}/read`);
}

export function markAllNotificationsRead() {
  return httpClient.post<void>("/notifications/read-all");
}
