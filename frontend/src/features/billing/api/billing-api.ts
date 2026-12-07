import type { PagedFetcher } from "@/components/shared/data-table";
import { httpClient } from "@/lib/http/http-client";
import type { SyncRequest, SyncRun, SyncRunDetail, SyncSchedule } from "../sync-types";

const syncRunsPath = "/billing/sync/runs";

export function getSyncRuns(query: string, signal: AbortSignal) {
  return httpClient.get<BillingPageResponse<SyncRun>>(`${syncRunsPath}?${query}`, { signal });
}

export function getSyncRun(id: SyncRun["id"], signal: AbortSignal) {
  return httpClient.get<SyncRunDetail>(`${syncRunsPath}/${id}`, { signal });
}

export function getSyncSchedule(_key: string, signal: AbortSignal) {
  return httpClient.get<SyncSchedule>("/billing/sync/schedule", { signal });
}

export function requestSyncRun(body: SyncRequest) {
  return httpClient.post<SyncRun>(syncRunsPath, { body });
}

type BillingPageResponse<Row> = {
  items: Row[];
  total: number;
  limit: number;
  offset: number;
};

export function createBillingFetcher<Row>(resource: string, searchable: boolean, filters: Record<string, string> = {}): PagedFetcher<Row> {
  return ({ q, limit, offset, signal }) => {
    const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (searchable && q.trim()) params.set("q", q.trim());
    for (const [name, value] of Object.entries(filters)) params.set(name, value);
    return httpClient.get<BillingPageResponse<Row>>(`/billing/${resource}?${params}`, { signal });
  };
}
