import type { PagedFetcher } from "@/components/shared/data-table";
import { httpClient } from "@/lib/http/http-client";
import type { ExportColumn, ExportFormat } from "@/lib/table-export";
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

export type BillingFilters = Record<string, string | string[]>;

export function createBillingFetcher<Row>(resource: string, searchable: boolean, filters: BillingFilters = {}): PagedFetcher<Row> {
  return ({ q, limit, offset, signal }) => {
    const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (searchable && q.trim()) params.set("q", q.trim());
    appendFilters(params, filters);
    return httpClient.get<BillingPageResponse<Row>>(`/billing/${resource}?${params}`, { signal });
  };
}

/** Empty filter values ("" or []) mean "Todos": the parameter is omitted. A list is sent as repeated parameters. */
export function appendFilters(params: URLSearchParams, filters: BillingFilters) {
  for (const [name, value] of Object.entries(filters)) {
    if (Array.isArray(value)) for (const item of value) params.append(name, item);
    else if (value !== "") params.set(name, value);
  }
}

/** Every row of a catalog, following the backend pages (limit 200), for selector options. */
export async function getAllCatalogItems<Row>(slug: string, signal: AbortSignal): Promise<Row[]> {
  const items: Row[] = [];
  for (let offset = 0; ; ) {
    const page = await httpClient.get<BillingPageResponse<Row>>(`/billing/catalogs/${slug}?limit=200&offset=${offset}`, { signal });
    items.push(...page.items);
    offset += page.items.length;
    if (page.items.length === 0 || offset >= page.total) return items;
  }
}

export type OwnCatalogInput = { codigo: string; nombre: string; descripcion: string | null; activo: boolean };

export function createOwnCatalogItem(slug: string, body: OwnCatalogInput) {
  return httpClient.post<unknown>(`/billing/catalogs/${slug}`, { body });
}

export function updateOwnCatalogItem(slug: string, id: string, body: OwnCatalogInput) {
  return httpClient.put<unknown>(`/billing/catalogs/${slug}/${id}`, { body });
}

export function deleteOwnCatalogItem(slug: string, id: string) {
  return httpClient.delete<unknown>(`/billing/catalogs/${slug}/${id}`);
}

/** Same rows the table shows (period and search), streamed by the backend as one file. */
export function downloadCatalogExport(
  slug: string,
  options: { filters: BillingFilters; search: string; columns: readonly ExportColumn[]; format: ExportFormat; signal: AbortSignal },
) {
  const params = new URLSearchParams();
  appendFilters(params, options.filters);
  if (options.search.trim()) params.set("q", options.search.trim());
  params.set("formato", options.format);
  for (const column of options.columns) params.append("columnas", `${column.id}:${column.type}`);
  return httpClient.getBlob(`/billing/catalogs/${slug}/export?${params}`, { signal: options.signal });
}
