import { createSseParser } from "./sse-parser";
import type { ConnectionStatus, RealtimeEvent } from "./realtime-bus";

type Options = {
  url: string; getToken: () => string | null; refresh: () => Promise<void>;
  onEvent: (event: RealtimeEvent) => void; onStatus: (status: ConnectionStatus) => void;
  fetcher?: typeof fetch; random?: () => number; initialId?: string; saveId?: (id: string) => void;
};
export function createRealtimeClient(options: Options) {
  let running = false;
  let lastId = options.initialId;
  let controller: AbortController | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  let failures = 0;
  const stop = () => {
    running = false; clearTimeout(retry); clearTimeout(watchdog); controller?.abort();
  };
  async function connect() {
    if (!running || !options.getToken()) { stop(); return; }
    options.onStatus(failures ? "offline" : "connecting");
    const current = new AbortController(); controller = current;
    const touch = () => { clearTimeout(watchdog); watchdog = setTimeout(() => current.abort(), 45001); };
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    try {
      touch();
      const request = () => {
        const headers = new Headers({ Accept: "text/event-stream", Authorization: `Bearer ${options.getToken()}` });
        if (lastId) headers.set("Last-Event-ID", lastId);
        return (options.fetcher ?? globalThis.fetch)(options.url, { headers, credentials: "include", signal: current.signal });
      };
      let response = await request();
      if (response.status === 401) {
        await response.body?.cancel(); await options.refresh();
        if (!running || current.signal.aborted || !options.getToken()) return;
        response = await request();
      }
      if (!response.ok || !response.body) throw new Error("Stream unavailable");
      if (!running || current.signal.aborted) { await response.body.cancel(); return; }
      const parse = createSseParser(frame => {
        if (frame.type === "ready") { failures = 0; options.onStatus("online"); return; }
        if (!frame.id || !/^\d+$/.test(frame.id) || (lastId && BigInt(frame.id) <= BigInt(lastId))) return;
        let data: unknown;
        try { data = JSON.parse(frame.data); } catch { return; }
        lastId = frame.id; options.saveId?.(lastId);
        options.onEvent({ ...frame, data });
      });
      reader = response.body.getReader(); const decoder = new TextDecoder();
      while (running && !current.signal.aborted) {
        const chunk = await reader.read(); if (chunk.done) break;
        touch(); parse(decoder.decode(chunk.value, { stream: true }));
      }
    } catch { /* Retry transient transport and authentication failures without overlapping streams. */ }
    finally {
      clearTimeout(watchdog); current.abort(); await reader?.cancel().catch(() => undefined);
      if (running) {
        options.onStatus("offline");
        const delay = Math.min(30000, 1000 * 2 ** Math.min(failures++, 5)) * (1 + (options.random ?? Math.random)() * 0.2);
        retry = setTimeout(() => void connect(), Math.min(30000, delay));
      }
    }
  }
  return { start() { if (!running) { running = true; void connect(); } return stop; }, stop };
}
