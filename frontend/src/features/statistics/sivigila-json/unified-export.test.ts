import { describe, expect, it } from "vitest";
import { unifiedSections } from "./unified-export";
import type { ProcessedTable, TableId } from "./types";

const table = (columns: string[], rows: Record<string, unknown>[]): ProcessedTable => ({
  columns: columns.map(id => ({ id, label: id, type: "text" as const })), rows,
} as ProcessedTable);

describe("unifiedSections", () => {
  it("keeps headers and rows of each table, in tab order", () => {
    const tables = {
      transaccion: table(["numFactura"], [{ numFactura: "F1" }]),
      usuarios: table(["a", "b"], [{ a: "1", b: "2" }]),
      consultas: table(["c"], [{ c: "x" }]),
      procedimientos: table(["d"], [{ d: "y" }]),
    } as Record<TableId, ProcessedTable>;
    const sections = unifiedSections(tables);
    expect(sections.map(s => s.tabla)).toEqual(["transaccion", "usuarios", "consultas", "procedimientos"]);
    expect(sections[1].columnas.map(c => c.id)).toEqual(["a", "b"]);
    expect(sections[1].filas).toEqual([{ a: "1", b: "2" }]);
  });

  it("omits tables without columns, which the backend rejects", () => {
    const tables = {
      transaccion: table(["numFactura"], [{ numFactura: "F1" }]),
      usuarios: table([], []), consultas: table([], []), procedimientos: table([], []),
    } as Record<TableId, ProcessedTable>;
    expect(unifiedSections(tables).map(s => s.tabla)).toEqual(["transaccion"]);
  });
});
