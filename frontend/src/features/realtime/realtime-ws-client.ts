import type { ConnectionStatus, RealtimeEvent } from "./realtime-bus";

/** Close codes sent by the backend (events_router.py). */
const UNAUTHORIZED = 4401;
const NEVER_OPENED_LIMIT = 3;
const SILENCE_MS = 45001; // the server pings every 15 s

type SocketLike = {
  readyState: number; send(data: string): void; close(code?: number): void;
  onopen: ((e: unknown) => void) | null; onmessage: ((e: { data: unknown }) => void) | null;
  onclose: ((e: { code: number }) => void) | null; onerror: ((e: unknown) => void) | null;
};
type Options = {
  url: string; getToken: () => string | null; refresh: () => Promise<void>;
  onEvent: (event: RealtimeEvent) => void; onStatus: (status: ConnectionStatus) => void;
  /** Called when the browser or an intermediate proxy never lets a WebSocket open. */
  onUnsupported?: () => void;
  create?: (url: string) => SocketLike; random?: () => number;
  initialId?: string; saveId?: (id: string) => void;
};

/** Converts the API base (relative or absolute http(s)) into a ws(s) endpoint URL. */
export function toWebSocketUrl(apiBaseUrl: string, path: string, base = globalThis.location?.href) {
  const url = new URL(`${apiBaseUrl.replace(/\/+$/, "")}${path}`, base);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.toString();
}

export function createRealtimeWsClient(options: Options) {
  let running = false;
  let lastId = options.initialId;
  let socket: SocketLike | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  let failures = 0;
  let neverOpened = 0;
  const stop = () => {
    running = false; clearTimeout(retry); clearTimeout(watchdog);
    const current = socket; socket = undefined;
    if (current) { current.onclose = null; current.onmessage = null; current.close(1000); }
  };
  const schedule = (immediate: boolean) => {
    if (!running) return;
    options.onStatus("offline");
    const delay = immediate ? 0 : Math.min(30000, 1000 * 2 ** Math.min(failures++, 5)) * (1 + (options.random ?? Math.random)() * 0.2);
    retry = setTimeout(() => void connect(), Math.min(30000, delay));
  };
  async function connect() {
    if (!running || !options.getToken()) { stop(); return; }
    options.onStatus(failures ? "offline" : "connecting");
    let opened = false;
    const current = (options.create ?? (url => new WebSocket(url) as unknown as SocketLike))(options.url);
    socket = current;
    const touch = () => { clearTimeout(watchdog); watchdog = setTimeout(() => current.close(), SILENCE_MS); };
    touch();
    current.onopen = () => {
      opened = true;
      // The token travels in the first frame, never in the URL.
      current.send(JSON.stringify({ type: "auth", token: options.getToken(), after: lastId ? Number(lastId) : null }));
    };
    current.onmessage = ({ data }) => {
      touch();
      let message: { type?: string; id?: number; data?: unknown };
      try { message = JSON.parse(String(data)); } catch { return; }
      if (message.type === "ready") { failures = 0; neverOpened = 0; options.onStatus("online"); return; }
      if (message.type === "ping" || typeof message.type !== "string") return;
      if (typeof message.id !== "number" || (lastId && BigInt(message.id) <= BigInt(lastId))) return; // dedupe
      lastId = String(message.id); options.saveId?.(lastId);
      options.onEvent({ type: message.type, id: lastId, data: message.data });
    };
    current.onerror = () => undefined; // onclose always follows and drives the retry
    current.onclose = ({ code }) => {
      clearTimeout(watchdog);
      if (socket === current) socket = undefined;
      if (!running) return;
      if (!opened && ++neverOpened >= NEVER_OPENED_LIMIT) { stop(); options.onStatus("offline"); options.onUnsupported?.(); return; }
      if (code === UNAUTHORIZED) {
        // Expired access token or revoked session: refresh once through the shared path, then resume.
        void options.refresh().catch(() => undefined).finally(() => schedule(Boolean(options.getToken())));
        return;
      }
      schedule(false);
    };
  }
  return { start() { if (!running) { running = true; void connect(); } return stop; }, stop };
}
