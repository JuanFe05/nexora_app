import { createContext, useContext } from "react";
import { createRealtimeBus, type ConnectionStatus } from "./realtime-bus";
const fallback = { status: "offline" as ConnectionStatus, subscribe: createRealtimeBus().subscribe };
export const RealtimeContext = createContext(fallback);
/** Optional outside the authenticated shell (including isolated component tests). */
export const useRealtime = () => useContext(RealtimeContext);
