import { useEffect, useState } from "react";
import { usePagedQuery, type PagedFetcher } from "@/components/shared/data-table";
import type { ReturnFilters, ReturnRow, ReturnView } from "../../return-types";

type Saved = { applied: ReturnFilters; page: number; pageSize: number };
const keyFor = (view: ReturnView) => `billing:returns:${view}`;
function read(view: ReturnView): Saved {
  const fallback = { applied: { vista: view }, page: 1, pageSize: 10 };
  if (view !== "mias" && view !== "gestionadas") return fallback;
  try {
    const saved = JSON.parse(sessionStorage.getItem(keyFor(view)) ?? "null") as Saved | null;
    if (saved?.applied?.vista === view && Number.isInteger(saved.page) && saved.page > 0 && [10, 25, 50, 100].includes(saved.pageSize)) return saved;
  } catch { /* Storage can be unavailable or contain an obsolete value. */ }
  return fallback;
}

export function useReturnsListState(view: ReturnView) {
  const [initial] = useState(() => read(view));
  const [applied, setApplied] = useState<ReturnFilters>(initial.applied);
  return { initial, applied, setApplied };
}

export function useReturnsPagedQuery(view: ReturnView, applied: ReturnFilters, initial: Saved, fetcher: PagedFetcher<ReturnRow>) {
  const query = usePagedQuery<ReturnRow>({ fetcher, initialPageSize: initial.pageSize });
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    query.setPage(initial.page);
    setRestored(true);
  }, [initial.page, query.setPage]);
  useEffect(() => {
    if (!restored || (view !== "mias" && view !== "gestionadas")) return;
    try {
      if (query.page === 1 && query.pageSize === 10 && Object.keys(applied).every(key => key === "vista" || !applied[key as keyof ReturnFilters])) sessionStorage.removeItem(keyFor(view));
      else sessionStorage.setItem(keyFor(view), JSON.stringify({ applied, page: query.page, pageSize: query.pageSize }));
    } catch { /* Navigation still works when storage is disabled. */ }
  }, [view, applied, query.page, query.pageSize, restored]);
  return query;
}
