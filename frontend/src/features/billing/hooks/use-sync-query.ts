import { useCallback, useEffect, useEffectEvent, useState, useSyncExternalStore } from "react";

export function useSyncQuery<Key, Data>(key: Key, load: (key: Key, signal: AbortSignal) => Promise<Data>) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ key: Key; revision: number; data?: Data; error?: unknown }>();
  const reload = useCallback(() => setRevision(current => current + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function fetchData() {
      try {
        const data = await load(key, signal);
        if (!signal.aborted) setResult({ key, revision, data });
      } catch (error: unknown) {
        if (!signal.aborted) {
          setResult(current => ({ key, revision, error, data: current?.key === key ? current?.data : undefined }));
        }
      }
    }
    void fetchData();
    return () => controller.abort();
  }, [key, load, revision]);

  const current = result?.key === key ? result : undefined;
  return {
    data: current?.data,
    error: current?.error,
    loading: !current,
    pending: current?.revision !== revision,
    reload,
  };
}

function subscribeVisibility(onChange: () => void) {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}
const isVisible = () => document.visibilityState === "visible";

export function useSyncPolling(active: boolean, refresh: () => void) {
  const visible = useSyncExternalStore(subscribeVisibility, isVisible, () => false);
  const onTick = useEffectEvent(() => {
    if (isVisible()) refresh();
  });

  useEffect(() => {
    if (!active || !visible) return;
    const timer = setInterval(() => onTick(), 5000);
    return () => clearInterval(timer);
  }, [active, visible]);
}
