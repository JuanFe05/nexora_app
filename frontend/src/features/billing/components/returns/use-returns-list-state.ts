import { useEffect, useState } from "react";
import { useAuth } from "@/features/auth/use-auth";
import { authSession } from "@/features/auth/session/session";
import { usePagedQuery, type PagedFetcher } from "@/components/shared/data-table";
import type { ReturnFilters, ReturnRow, ReturnView } from "../../return-types";

type Saved = { applied: ReturnFilters; page: number; pageSize: number };
const keyFor = (view: ReturnView, userId: string) => `billing:returns:${userId}:${view}`;
// Keep the logout observer alive after screens unmount; navigation is not logout.
let previousUser = authSession.getSnapshot().user?.id;
authSession.subscribe(() => {
  const next = authSession.getSnapshot();
  if (previousUser && next.status === "anonymous") {
    try {
      for (const view of ["mias", "gestionadas"] as const) sessionStorage.removeItem(keyFor(view, previousUser));
    } catch { /* Storage is optional. */ }
  }
  previousUser = next.user?.id;
});
function read(view: ReturnView, userId?: string): Saved {
  const fallback = { applied: { vista: view }, page: 1, pageSize: 10 };
  if (!userId || (view !== "mias" && view !== "gestionadas")) return fallback;
  try {
    const saved = JSON.parse(sessionStorage.getItem(keyFor(view, userId)) ?? "null") as Saved | null;
    if (saved?.applied?.vista === view && Number.isInteger(saved.page) && saved.page > 0 && [10, 25, 50, 100].includes(saved.pageSize)) return saved;
  } catch { /* Storage can be unavailable or contain an obsolete value. */ }
  return fallback;
}

export function useReturnsListState(view: ReturnView) {
  const { user } = useAuth();
  const [initial] = useState(() => read(view, user?.id));
  const [applied, setApplied] = useState<ReturnFilters>(initial.applied);
  return { initial, applied, setApplied };
}

export function useReturnsPagedQuery(view: ReturnView, applied: ReturnFilters, initial: Saved, fetcher: PagedFetcher<ReturnRow>) {
  const { user } = useAuth();
  const userId = user?.id;
  const query = usePagedQuery<ReturnRow>({ fetcher, initialPageSize: initial.pageSize });
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    query.setPage(initial.page);
    setRestored(true);
  }, [initial.page, query.setPage]);
  useEffect(() => {
    if (!userId || !restored || (view !== "mias" && view !== "gestionadas")) return;
    try {
      if (query.page === 1 && query.pageSize === 10 && Object.keys(applied).every(key => key === "vista" || !applied[key as keyof ReturnFilters])) sessionStorage.removeItem(keyFor(view, userId));
      else sessionStorage.setItem(keyFor(view, userId), JSON.stringify({ applied, page: query.page, pageSize: query.pageSize }));
    } catch { /* Navigation still works when storage is disabled. */ }
  }, [view, userId, applied, query.page, query.pageSize, restored]);
  return query;
}
