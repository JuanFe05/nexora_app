// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { createRealtimeBus } from "../realtime/realtime-bus";
import { RealtimeContext } from "../realtime/use-realtime";
import { useBillingStateOptions } from "./use-billing-state-options";
import { getAllCatalogItems } from "./api/billing-api";
vi.mock("./api/billing-api", () => ({getAllCatalogItems:vi.fn()}));
afterEach(() => {cleanup(); vi.useRealTimers(); vi.resetAllMocks();});
it("loads options, preserves active filtering and refetches only declared catalogs", async () => {
 vi.useFakeTimers(); const bus = createRealtimeBus();
 vi.mocked(getAllCatalogItems).mockResolvedValue([{id:"1",nombre:"Active",activo:true},{id:"2",nombre:"Inactive",activo:false}]);
 const wrapper = ({children}:{children:ReactNode}) => <RealtimeContext.Provider value={{status:"online",subscribe:bus.subscribe}}>{children}</RealtimeContext.Provider>;
 const {result} = renderHook(() => useBillingStateOptions(true),{wrapper});
 await act(async () => {}); expect(result.current.gestion).toHaveLength(1); expect(getAllCatalogItems).toHaveBeenCalledTimes(2);
 act(() => bus.emit({type:"catalog.changed",data:{catalogo:"empresas"}})); await act(() => vi.advanceTimersByTimeAsync(300)); expect(getAllCatalogItems).toHaveBeenCalledTimes(2);
 act(() => {bus.emit({type:"catalog.changed",data:{catalogo:"estados-origen"}}); bus.emit({type:"catalog.changed",data:{catalogo:"estados-gestion"}});});
 await act(() => vi.advanceTimersByTimeAsync(300)); expect(getAllCatalogItems).toHaveBeenCalledTimes(4);
});
