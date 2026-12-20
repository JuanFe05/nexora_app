// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { createRealtimeBus } from "../realtime/realtime-bus";
import { RealtimeContext } from "../realtime/use-realtime";
import { usePagedQuery } from "@/components/shared/data-table/use-paged-query";
import { useSupportDeliveryRefresh } from "./use-support-delivery-refresh";

afterEach(() => { cleanup(); vi.useRealTimers(); });
function setup(slug: string) {
  vi.useFakeTimers();
  const bus = createRealtimeBus();
  const reload = vi.fn();
  const wrapper = ({ children }: { children: ReactNode }) => <RealtimeContext.Provider value={{ status: "online", subscribe: bus.subscribe }}>{children}</RealtimeContext.Provider>;
  const hook = renderHook(() => useSupportDeliveryRefresh(slug, reload), { wrapper });
  const emit = (kind: string) => act(() => bus.emit({ type: "support.delivered", data: { tipo_registro: kind, id_registro: "r1" } }));
  const tick = () => act(() => vi.advanceTimersByTime(300));
  return { bus, reload, hook, emit, tick, wrapper };
}
it.each([["admisiones", "ADMISION", "TRANSACCION"], ["transacciones", "TRANSACCION", "ADMISION"]])("debounces matching events for %s and ignores other kinds", (slug, kind, other) => {
  const { emit, tick, reload } = setup(slug);
  emit(other); tick(); expect(reload).not.toHaveBeenCalled();
  emit(kind); emit(kind); emit(kind);
  expect(reload).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(299)); expect(reload).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(1)); expect(reload).toHaveBeenCalledTimes(1);
});
it.each(["admisiones", "transacciones", "empresas"])("resync refreshes only Radicadores: %s", slug => {
  const { bus, tick, reload } = setup(slug);
  act(() => bus.emit({ type: "resync", data: null })); tick();
  expect(reload).toHaveBeenCalledTimes(slug === "empresas" ? 0 : 1);
});
it("cleans up queued refresh and subscription on unmount", () => {
  const { hook, emit, tick, reload } = setup("admisiones");
  emit("ADMISION"); hook.unmount(); tick(); emit("ADMISION"); tick();
  expect(reload).not.toHaveBeenCalled();
});
it("refreshes the right Radicador on changed events and both on a coarse change", () => {
 const {bus,tick,reload} = setup("admisiones");
 act(() => bus.emit({type:"radicador.changed",data:{tipo_registro:"TRANSACCION",id_registro:"r"}})); tick(); expect(reload).not.toHaveBeenCalled();
 act(() => bus.emit({type:"radicador.changed",data:{tipo_registro:"ADMISION",id_registro:"r"}})); tick(); expect(reload).toHaveBeenCalledTimes(1);
 act(() => bus.emit({type:"radicador.changed",data:{tipo_registro:null,id_registro:null}})); tick(); expect(reload).toHaveBeenCalledTimes(2);
 act(() => bus.emit({type:"catalog.changed",data:{catalogo:"estados-gestion"}})); tick(); expect(reload).toHaveBeenCalledTimes(3);
});
it("works outside a realtime provider", () => {
  expect(() => renderHook(() => useSupportDeliveryRefresh("admisiones", vi.fn()))).not.toThrow();
});
it("reloads using the current query and applied filters without resetting page state", async () => {
  const { bus, wrapper } = setup("transacciones");
  const filters = { fecha_inicial: "2026-01-01", fecha_final: "2026-01-31", estado_gestion: "Pendiente" };
  const fetcher = vi.fn(async (params: { q: string; limit: number; offset: number }) => ({ items: [{ ...filters, ...params }], total: 100 }));
  const { result } = renderHook(() => {
    const query = usePagedQuery({ fetcher });
    useSupportDeliveryRefresh("transacciones", query.reload);
    return query;
  }, { wrapper });
  await act(async () => {});
  act(() => { result.current.setPageSize(10); result.current.setSearch("paciente"); });
  await act(async () => vi.advanceTimersByTime(300));
  await act(async () => result.current.setPage(3));
  fetcher.mockClear();
  act(() => bus.emit({ type: "support.delivered", data: { tipo_registro: "TRANSACCION" } }));
  await act(async () => vi.advanceTimersByTime(300));
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith(expect.objectContaining({ q: "paciente", limit: 10, offset: 20 }));
  expect(result.current.page).toBe(3); expect(result.current.search).toBe("paciente");
  expect(result.current.items[0]).toMatchObject(filters);
});
