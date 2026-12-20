import type { RealtimeEvent } from "./realtime-bus";
export type Resource = "devoluciones" | "radicador:ADMISION" | "radicador:TRANSACCION" | `catalogo:${string}`;
const radicadores: Resource[] = ["radicador:ADMISION", "radicador:TRANSACCION"];
/** Backend events describe invalidation, never replacement or optimistic row data. */
export function affectedResources(event: RealtimeEvent, subscribed: readonly string[] = []): Set<string> {
  if (event.type === "resync") return new Set(subscribed);
  if (event.type.startsWith("return.")) return new Set(["devoluciones"]);
  const data = event.data;
  if (!data || typeof data !== "object" || Array.isArray(data)) return new Set();
  if (event.type === "radicador.changed" || event.type === "support.delivered") {
    const kind = "tipo_registro" in data ? data.tipo_registro : undefined;
    if (kind === "ADMISION" || kind === "TRANSACCION") return new Set([`radicador:${kind}`]);
    if (event.type === "radicador.changed" && kind == null) return new Set(radicadores);
  }
  if (event.type === "catalog.changed" && "catalogo" in data && typeof data.catalogo === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(data.catalogo)) {
    return new Set([`catalogo:${data.catalogo}`, ...(data.catalogo === "estados-gestion" ? radicadores : [])]);
  }
  return new Set();
}
