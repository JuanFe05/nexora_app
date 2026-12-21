// @vitest-environment jsdom
import { useEffect } from "react";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AuthContext } from "@/features/auth/auth-context";
import { RealtimeProvider } from "./realtime-provider";
import { useRealtime } from "./use-realtime";
import type { ConnectionStatus } from "./realtime-bus";
const mock = vi.hoisted(() => ({
  status: undefined as undefined | ((status: ConnectionStatus) => void), stop: vi.fn(),
  unsupported: undefined as undefined | (() => void), sse: vi.fn(),
}));
vi.mock("./realtime-ws-client", () => ({
  toWebSocketUrl: () => "ws://test/events/ws",
  createRealtimeWsClient: (options: { onStatus: typeof mock.status; onUnsupported: () => void }) => {
    mock.status = options.onStatus; mock.unsupported = options.onUnsupported;
    return { start: () => { options.onStatus?.("offline"); return mock.stop; } };
  },
}));
vi.mock("./realtime-client", () => ({ createRealtimeClient: (options: { onStatus: typeof mock.status }) => {
  mock.sse(); mock.status = options.onStatus; return { start: () => { options.onStatus?.("offline"); return mock.stop; } };
} }));
vi.mock("@/features/auth/session/session", () => ({ authSession: { refresh: vi.fn(), subscribe: () => () => {} } }));
afterEach(() => { cleanup(); vi.useRealTimers(); });
it("emits bounded offline recovery and an immediate reconnect resync, stopping on unmount", async () => {
  vi.useFakeTimers(); const received = vi.fn();
  function Consumer() { const { subscribe } = useRealtime(); useEffect(() => subscribe(["resync"], received), [subscribe]); return null; }
  const auth = { status: "authenticated", user: { id: "u1" } } as React.ContextType<typeof AuthContext>;
  const view = render(<AuthContext.Provider value={auth}><RealtimeProvider><Consumer /></RealtimeProvider></AuthContext.Provider>);
  await act(() => vi.advanceTimersByTimeAsync(20000)); expect(received).not.toHaveBeenCalled();
  await act(() => vi.advanceTimersByTimeAsync(1000)); expect(received).toHaveBeenCalledTimes(1);
  await act(() => vi.advanceTimersByTimeAsync(30000)); expect(received).toHaveBeenCalledTimes(2);
  act(() => mock.status?.("online")); expect(received).toHaveBeenCalledTimes(3);
  await act(() => vi.advanceTimersByTimeAsync(60000)); expect(received).toHaveBeenCalledTimes(3);
  view.unmount(); expect(mock.stop).toHaveBeenCalled();
});

it("falls back to SSE when the WebSocket can never open", async () => {
  mock.sse.mockClear(); const auth = { status: "authenticated", user: { id: "u2" } } as React.ContextType<typeof AuthContext>;
  render(<AuthContext.Provider value={auth}><RealtimeProvider><div /></RealtimeProvider></AuthContext.Provider>);
  expect(mock.sse).not.toHaveBeenCalled(); act(() => mock.unsupported?.()); expect(mock.sse).toHaveBeenCalledTimes(1);
});
