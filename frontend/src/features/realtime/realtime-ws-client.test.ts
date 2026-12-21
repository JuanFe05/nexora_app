import { describe, it, expect, vi, afterEach } from "vitest";
import { createRealtimeWsClient, toWebSocketUrl } from "./realtime-ws-client";

type FakeSocket = {
  sent: string[]; onopen: ((e: unknown) => void) | null; onmessage: ((e: { data: unknown }) => void) | null;
  onclose: ((e: { code: number }) => void) | null; onerror: ((e: unknown) => void) | null;
  readyState: number; send(d: string): void; close(code?: number): void;
};

afterEach(() => vi.useRealTimers());

function fakeSockets() {
  const sockets: FakeSocket[] = [];
  const create = vi.fn(() => {
    const s: FakeSocket = { readyState: 1, sent: [] as string[], onopen: null, onmessage: null, onclose: null, onerror: null,
      send(d: string) { s.sent.push(d); }, close: () => undefined };
    sockets.push(s); return s;
  });
  return { sockets, create };
}
const frame = (s: FakeSocket, m: unknown) => s.onmessage?.({ data: JSON.stringify(m) });

describe("WebSocket realtime client", () => {
  it("builds ws/wss URLs from relative and absolute API bases", () => {
    expect(toWebSocketUrl("/api/v1", "/events/ws", "https://app.test/x")).toBe("wss://app.test/api/v1/events/ws");
    expect(toWebSocketUrl("http://localhost:8000/api/v1/", "/events/ws", "http://a")).toBe("ws://localhost:8000/api/v1/events/ws");
  });
  it("authenticates in the first frame, dedupes ids and resumes from the cursor", async () => {
    vi.useFakeTimers(); const { sockets, create } = fakeSockets(); const onEvent = vi.fn(); const status = vi.fn();
    const client = createRealtimeWsClient({ url: "ws://x", getToken: () => "tok", refresh: async () => {}, create, random: () => 0, onEvent, onStatus: status });
    const stop = client.start(); await vi.advanceTimersByTimeAsync(0);
    sockets[0].onopen?.({});
    expect(JSON.parse(sockets[0].sent[0])).toEqual({ type: "auth", token: "tok", after: null });
    frame(sockets[0], { type: "ready" }); expect(status).toHaveBeenLastCalledWith("online");
    frame(sockets[0], { id: 4, type: "return.created", data: { a: 1 } });
    frame(sockets[0], { id: 4, type: "return.created", data: {} }); frame(sockets[0], { type: "ping" });
    expect(onEvent).toHaveBeenCalledExactlyOnceWith({ type: "return.created", id: "4", data: { a: 1 } });
    sockets[0].onclose?.({ code: 1006 }); await vi.advanceTimersByTimeAsync(1000);
    sockets[1].onopen?.({}); expect(JSON.parse(sockets[1].sent[0]).after).toBe(4); stop();
  });
  it("refreshes the session once on 4401 and reconnects", async () => {
    vi.useFakeTimers(); const { sockets, create } = fakeSockets(); const refresh = vi.fn().mockResolvedValue(undefined);
    const stop = createRealtimeWsClient({ url: "ws://x", getToken: () => "tok", refresh, create, random: () => 0, onEvent: vi.fn(), onStatus: vi.fn() }).start();
    await vi.advanceTimersByTimeAsync(0); sockets[0].onopen?.({}); sockets[0].onclose?.({ code: 4401 });
    await vi.advanceTimersByTimeAsync(0);
    expect(refresh).toHaveBeenCalledTimes(1); expect(sockets).toHaveLength(2); stop();
  });
  it("reports unsupported after repeated handshakes that never open, and stops on logout", async () => {
    vi.useFakeTimers(); const { sockets, create } = fakeSockets(); const onUnsupported = vi.fn(); let token: string | null = "t";
    const stop = createRealtimeWsClient({ url: "ws://x", getToken: () => token, refresh: async () => {}, create, random: () => 0, onEvent: vi.fn(), onStatus: vi.fn(), onUnsupported }).start();
    for (let i = 0; i < 3; i++) { await vi.advanceTimersByTimeAsync(40000); sockets[i].onclose?.({ code: 1006 }); }
    expect(onUnsupported).toHaveBeenCalledTimes(1); expect(sockets).toHaveLength(3);
    stop(); token = null; await vi.advanceTimersByTimeAsync(60000); expect(sockets).toHaveLength(3);
  });
});
