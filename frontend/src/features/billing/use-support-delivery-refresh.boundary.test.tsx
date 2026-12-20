// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { createRealtimeBus } from "../realtime/realtime-bus";
import { RealtimeContext } from "../realtime/use-realtime";
import { useSupportDeliveryRefresh } from "./use-support-delivery-refresh";

afterEach(() => { cleanup(); vi.useRealTimers(); });

it("rejects malformed kinds and cancels a pending old-kind refresh", () => {
  vi.useFakeTimers();
  const bus = createRealtimeBus();
  const reload = vi.fn();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <RealtimeContext.Provider value={{ status: "online", subscribe: bus.subscribe }}>{children}</RealtimeContext.Provider>
  );
  const hook = renderHook(
    ({ slug }) => useSupportDeliveryRefresh(slug, reload),
    { wrapper, initialProps: { slug: "admisiones" } },
  );
  act(() => {
    for (const data of [null, {}, "ADMISION", { tipo_registro: "admision" }]) {
      bus.emit({ type: "support.delivered", data });
    }
    vi.advanceTimersByTime(300);
  });
  expect(reload).not.toHaveBeenCalled();
  act(() => bus.emit({ type: "support.delivered", data: { tipo_registro: "ADMISION" } }));
  hook.rerender({ slug: "transacciones" });
  act(() => vi.advanceTimersByTime(300));
  expect(reload).not.toHaveBeenCalled();
  act(() => {
    bus.emit({ type: "support.delivered", data: { tipo_registro: "TRANSACCION" } });
    vi.advanceTimersByTime(300);
  });
  expect(reload).toHaveBeenCalledTimes(1);
});
