import { describe, it, expect, vi, afterEach } from "vitest";
import { createSseParser } from "./sse-parser";
import { createRealtimeClient } from "./realtime-client";

afterEach(() => vi.useRealTimers());
describe("SSE", () => {
  it("retries a 401 once through the shared refresh path", async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn().mockResolvedValue(new Response(null, { status: 401 }));
    const refresh = vi.fn().mockResolvedValue(undefined);
    const client = createRealtimeClient({ url: "/events", getToken: () => "token", refresh, fetcher, random: () => 0, onEvent: vi.fn(), onStatus: vi.fn() });
    const stop = client.start(); await vi.advanceTimersByTimeAsync(0);
    expect(fetcher).toHaveBeenCalledTimes(2); expect(refresh).toHaveBeenCalledTimes(1); stop();
  });
  it("aborts a silent heartbeat and reconnects without overlapping requests", async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn().mockImplementation((_url, init: RequestInit) => Promise.resolve(new Response(new ReadableStream({ start(c) {
      c.enqueue(new TextEncoder().encode("event: ready\n\n"));
      init.signal?.addEventListener("abort", () => c.error(new Error("aborted")));
    } }))));
    const status = vi.fn();
    const client = createRealtimeClient({ url: "/events", getToken: () => "token", refresh: async () => {}, fetcher, random: () => 0, onEvent: vi.fn(), onStatus: status });
    const stop = client.start(); await vi.advanceTimersByTimeAsync(45001);
    expect(status).toHaveBeenLastCalledWith("offline"); expect(fetcher).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000); expect(fetcher).toHaveBeenCalledTimes(2); stop();
  });
  it("parses split CRLF, comments, multiline data and ids", () => {
    const receive = vi.fn(); const parse = createSseParser(receive);
    for (const chunk of [": ping\r", "\n\r\nid: 12\r\nevent: return.created\r\ndata: {\r", "\ndata: }\r\n\r", "\n"]) parse(chunk);
    expect(receive).toHaveBeenCalledExactlyOnceWith({ id: "12", type: "return.created", data: "{\n}" });
  });
  it("deduplicates, resumes after backoff and stops on logout", async () => {
    vi.useFakeTimers(); let token: string | null = "token";
    const fetcher = vi.fn().mockImplementation(async () => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('id: 4\nevent: return.created\ndata: {}\n\nid: 4\nevent: return.created\ndata: {}\n\n')); c.close(); } })));
    const receive = vi.fn(); const client = createRealtimeClient({ url: "/events", getToken: () => token, refresh: async () => {}, fetcher, random: () => 0, onEvent: receive, onStatus: vi.fn() });
    const stop = client.start(); await vi.advanceTimersByTimeAsync(0);
    expect(receive).toHaveBeenCalledTimes(1); await vi.advanceTimersByTimeAsync(1000);
    expect(new Headers(fetcher.mock.calls[1][1].headers).get("Last-Event-ID")).toBe("4");
    token = null; stop(); await vi.advanceTimersByTimeAsync(60000); expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
