import type { Regime } from "./types";

/** Contributivo first: it is the first card in the import dialog and the first indicator. */
export const REGIMES: readonly { id: Regime; title: string }[] = [
  { id: "contributivo", title: "Régimen Contributivo" },
  { id: "subsidiado", title: "Régimen Subsidiado" },
];

export const TITLE: Record<Regime, string> = { subsidiado: "Régimen Subsidiado", contributivo: "Régimen Contributivo" };
