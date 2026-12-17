export type ConnectionStatus = "connecting" | "online" | "offline";
export type RealtimeEvent = { type: string; id?: string; data: unknown };
export function createRealtimeBus() {
  const listeners = new Set<{ types: readonly string[] | "*"; handler: (event: RealtimeEvent) => void }>();
  return {
    subscribe(types: readonly string[] | "*", handler: (event: RealtimeEvent) => void) {
      const entry = { types, handler }; listeners.add(entry);
      return () => { listeners.delete(entry); };
    },
    emit(event: RealtimeEvent) {
      listeners.forEach(({ types, handler }) => { if (types === "*" || types.includes(event.type)) handler(event); });
    },
  };
}
