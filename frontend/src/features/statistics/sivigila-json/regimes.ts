import type { Regime } from "./types";

export const REGIMES: readonly { id: Regime; title: string }[] = [
  { id: "subsidiado", title: "Régimen Subsidiado" },
  { id: "contributivo", title: "Régimen Contributivo" },
];
