import { TABLES } from "./consolidate";
import type { ExportBody } from "./api/sivigila-json-api";
import type { ProcessedTable, TableId } from "./types";

/** Sections of the joined export: every tab with columns, keeping its headers and rows (the backend rejects empty column lists). */
export function unifiedSections(tables: Record<TableId, ProcessedTable>): Omit<ExportBody, "formato">[] {
  return TABLES.flatMap(({ id }) => {
    const table = tables[id];
    if (table.columns.length === 0) return [];
    return [{
      tabla: id,
      columnas: table.columns.map(column => ({ id: column.id, type: "text" as const })),
      filas: table.rows as ExportBody["filas"],
    }];
  });
}
