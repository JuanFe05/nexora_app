import { useContext, useEffect, useState, type ReactNode } from "react";
import { env } from "@/config/env";
import { AuthContext } from "@/features/auth/auth-context";
import { authSession } from "@/features/auth/session/session";
import { tokenStore } from "@/features/auth/session/token-store";
import { createRealtimeBus, type ConnectionStatus } from "./realtime-bus";
import { createRealtimeClient } from "./realtime-client";
import { createRealtimeWsClient, toWebSocketUrl } from "./realtime-ws-client";
import { RealtimeContext } from "./use-realtime";

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const auth = useContext(AuthContext);
  const userId = auth?.status === "authenticated" ? auth.user?.id : undefined;
  const [bus] = useState(createRealtimeBus);
  const [status, setStatus] = useState<ConnectionStatus>("offline");
  useEffect(() => {
    if (!userId) return;
    const key = `realtime:last-id:${userId}`;
    let initialId: string | undefined;
    try { initialId = sessionStorage.getItem(key) ?? undefined; } catch { /* Optional persistence. */ }
    if (initialId && !/^\d+$/.test(initialId)) initialId = undefined;
    let offlineSince: number | undefined;
    let nextResync = 0;
    let wasOnline = false;
    let disconnected = false;
    const resync = () => bus.emit({ type: "resync", data: null });
    const fallback = setInterval(() => {
      if (offlineSince !== undefined && Date.now() - offlineSince > 20000 && Date.now() >= nextResync) {
        resync(); nextResync = Date.now() + 30000;
      }
    }, 1000);
    const handlers = {
      getToken: tokenStore.getAccessToken, refresh: authSession.refresh, initialId,
      saveId(id: string) { try { sessionStorage.setItem(key, id); } catch { /* Optional persistence. */ } },
      onEvent: bus.emit,
      onStatus(next: ConnectionStatus) {
        setStatus(next);
        if (next === "offline") { offlineSince ??= Date.now(); disconnected = true; }
        if (next === "online") {
          if (disconnected || wasOnline || initialId) resync();
          wasOnline = true; disconnected = false; offlineSince = undefined;
        }
      },
    };
    const base = env.apiBaseUrl;
    // WebSocket is the primary transport; SSE over the same outbox is the fallback when a
    // browser or proxy never lets a WebSocket open. Both share the cursor and the resync path.
    const startSse = () => createRealtimeClient({ ...handlers, url: `${base.replace(/\/+$/, "")}/events/stream` }).start();
    let stopTransport: () => void = () => undefined;
    if (typeof WebSocket === "undefined") stopTransport = startSse();
    else {
      stopTransport = createRealtimeWsClient({
        ...handlers, url: toWebSocketUrl(base, "/events/ws"),
        onUnsupported() { stopTransport = startSse(); },
      }).start();
    }
    const stop = () => stopTransport();
    const unsubscribe = authSession.subscribe(() => {
      if (authSession.getSnapshot().status !== "authenticated") { stop(); clearInterval(fallback); }
    });
    return () => { stop(); unsubscribe(); clearInterval(fallback); };
  }, [bus, userId]);
  return <RealtimeContext.Provider value={{ subscribe: bus.subscribe, status: userId ? status : "offline" }}>{children}</RealtimeContext.Provider>;
}
