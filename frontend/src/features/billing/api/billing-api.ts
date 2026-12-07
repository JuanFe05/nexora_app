import type { PagedFetcher } from "@/components/shared/data-table";
import { httpClient } from "@/lib/http/http-client";

type BillingPageResponse<Row> = {
  items: Row[];
  total: number;
  limit: number;
  offset: number;
};

export function createBillingFetcher<Row>(resource: string, searchable: boolean): PagedFetcher<Row> {
  return ({ q, limit, offset, signal }) => {
    const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (searchable && q.trim()) params.set("q", q.trim());
    return httpClient.get<BillingPageResponse<Row>>(`/billing/${resource}?${params}`, { signal });
  };
}
