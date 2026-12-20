// @vitest-environment jsdom
import { createRealtimeBus } from "@/features/realtime/realtime-bus";
import { RealtimeContext } from "@/features/realtime/use-realtime";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import * as api from "../../api/returns-api";
import type { ReturnDetail } from "../../return-types";
import { useReturnDetail } from "./use-return-detail";

vi.mock("../../api/returns-api", async importOriginal => ({ ...await importOriginal<typeof api>(), getReturn: vi.fn(), getReturnHistory: vi.fn() }));
afterEach(() => { cleanup(); vi.resetAllMocks(); });
const detail = (observacion: string) => ({ id: "d1", observacion } as unknown as ReturnDetail);
function setup() {
  const bus = createRealtimeBus();
  const wrapper = ({ children }: { children: ReactNode }) => <RealtimeContext.Provider value={{ status: "online", subscribe: bus.subscribe }}>{children}</RealtimeContext.Provider>;
  return { bus, ...renderHook(() => useReturnDetail("d1"), { wrapper }) };
}
it("re-queries an open return detail and its shown history when another session changes returns", async () => {
  vi.mocked(api.getReturn).mockResolvedValue(detail("antes"));
  vi.mocked(api.getReturnHistory).mockResolvedValue([detail("ciclo 1")]);
  const { bus, result } = setup();
  await waitFor(() => expect(result.current.detail?.observacion).toBe("antes"));
  await act(() => result.current.loadHistory());
  vi.mocked(api.getReturn).mockResolvedValue(detail("después"));
  act(() => bus.emit({ type: "return.updated", data: {} }));
  await waitFor(() => expect(result.current.detail?.observacion).toBe("después"));
  expect(api.getReturnHistory).toHaveBeenCalledTimes(2);
  expect(result.current.loading).toBe(false);
});
it("ignores events unrelated to returns", async () => {
  vi.mocked(api.getReturn).mockResolvedValue(detail("antes"));
  const { bus, result } = setup();
  await waitFor(() => expect(result.current.detail).not.toBeNull());
  act(() => bus.emit({ type: "radicador.changed", data: { tipo_registro: "ADMISION" } }));
  await new Promise(resolve => setTimeout(resolve, 450));
  expect(api.getReturn).toHaveBeenCalledTimes(1);
});
