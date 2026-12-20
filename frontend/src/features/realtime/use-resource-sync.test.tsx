// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { createRealtimeBus } from "./realtime-bus";
import { RealtimeContext } from "./use-realtime";
import { useResourceSync } from "./use-resource-sync";
afterEach(() => { cleanup(); vi.useRealTimers(); });
it("selectively coalesces, resyncs and cleans up changed resources and unmount", () => {
 vi.useFakeTimers(); const bus = createRealtimeBus(), invalidate = vi.fn();
 const subscribe = vi.fn(bus.subscribe);
 const wrapper = ({children}: {children: ReactNode}) => <RealtimeContext.Provider value={{status:"online",subscribe}}>{children}</RealtimeContext.Provider>;
 const hook = renderHook(({resources}) => useResourceSync(resources, invalidate), {wrapper, initialProps:{resources:["devoluciones"]}});
 act(() => { bus.emit({type:"support.delivered",data:{tipo_registro:"ADMISION"}}); bus.emit({type:"catalog.changed",data:null}); vi.advanceTimersByTime(300); });
 expect(invalidate).not.toHaveBeenCalled();
 act(() => { bus.emit({type:"return.created",data:{}}); vi.advanceTimersByTime(200); bus.emit({type:"return.updated",data:{}}); vi.advanceTimersByTime(299); });
 expect(invalidate).not.toHaveBeenCalled();
 act(() => vi.advanceTimersByTime(1)); expect(invalidate).toHaveBeenCalledExactlyOnceWith(new Set(["devoluciones"]));
 hook.rerender({resources:["devoluciones"]}); expect(subscribe).toHaveBeenCalledTimes(1);
 act(() => bus.emit({type:"resync",data:null}));
 hook.rerender({resources:["catalogo:empresas"]}); act(() => vi.advanceTimersByTime(300)); expect(invalidate).toHaveBeenCalledTimes(1);
 act(() => { bus.emit({type:"resync",data:null}); vi.advanceTimersByTime(300); }); expect(invalidate).toHaveBeenLastCalledWith(new Set(["catalogo:empresas"]));
 act(() => bus.emit({type:"resync",data:null})); hook.unmount(); act(() => { vi.advanceTimersByTime(300); bus.emit({type:"resync",data:null}); vi.advanceTimersByTime(300); }); expect(invalidate).toHaveBeenCalledTimes(2);
});
it("is passive without a provider", () => { expect(() => renderHook(() => useResourceSync(["devoluciones"], vi.fn()))).not.toThrow(); });
