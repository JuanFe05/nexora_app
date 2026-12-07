import { createContext, useContext, useLayoutEffect } from "react";

/** Lets a page ask the dashboard shell to give it exactly the available height (no page scroll). */
export const ViewportFillContext = createContext<(fill: boolean) => void>(() => undefined);

export function useViewportFill() {
  const setFill = useContext(ViewportFillContext);
  useLayoutEffect(() => {
    setFill(true);
    return () => setFill(false);
  }, [setFill]);
}
