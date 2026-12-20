import { useEffect, useRef } from "react";
import { useRealtime } from "./use-realtime";
import { affectedResources } from "./resource-sync";
import type { RealtimeEvent } from "./realtime-bus";
type Options = { debounceMs?: number; eventFilter?: (event: RealtimeEvent) => boolean };
/** One trailing backend re-query per matching burst; declarations are compared by value. */
export function useResourceSync(resources: readonly string[], onInvalidate: (resources: Set<string>) => void, options: Options = {}) {
  const { subscribe } = useRealtime();
  const current = useRef({ onInvalidate, filter: options.eventFilter });
  current.current = { onInvalidate, filter: options.eventFilter };
  const key = JSON.stringify([...new Set(resources)].sort());
  const delay = options.debounceMs ?? 300;
  useEffect(() => {
    const declared = JSON.parse(key) as string[];
    let timer: ReturnType<typeof setTimeout> | undefined;
    const pending = new Set<string>();
    const unsubscribe = subscribe("*", event => {
      if (current.current.filter && !current.current.filter(event)) return;
      const matched = [...affectedResources(event, declared)].filter(resource => declared.includes(resource));
      if (!matched.length) return;
      matched.forEach(resource => pending.add(resource));
      clearTimeout(timer);
      timer = setTimeout(() => {
        const invalidated = new Set(pending); pending.clear();
        current.current.onInvalidate(invalidated);
      }, delay);
    });
    return () => { unsubscribe(); clearTimeout(timer); };
  }, [subscribe, key, delay]);
}
