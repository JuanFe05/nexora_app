import type { ProcessedFile, ProcessedTable, Regime, TableId } from "./types";

export const TABLES: { id: TableId; title: string; indicator: string }[] = [
  { id: "transaccion", title: "Transacción", indicator: "Transacciones" },
  { id: "usuarios", title: "Usuarios", indicator: "Usuarios" },
  { id: "consultas", title: "Consultas", indicator: "Consultas" },
  { id: "procedimientos", title: "Procedimientos", indicator: "Procedimientos" },
];
/** Rows are consolidated subsidiado first, then contributivo, so the order is stable. */
export const ORDER: Regime[] = ["subsidiado", "contributivo"];

/** Consolidates both regimes in memory: union of columns in first-appearance order, real counts. */
export function consolidate(files: Partial<Record<Regime, ProcessedFile>>) {
  const present = ORDER.map((regime) => files[regime]).filter((file): file is ProcessedFile => Boolean(file));
  const tables = {} as Record<TableId, ProcessedTable>;
  const totales = {} as Record<TableId, number>;
  for (const { id } of TABLES) {
    const columns = [...new Set(present.flatMap((file) => file.tablas[id].columns.map((column) => column.id)))];
    const rows = present.flatMap((file) => file.tablas[id].rows);
    tables[id] = { columns: columns.map((column) => ({ id: column, label: column, type: "text" as const })), rows };
    totales[id] = rows.length;
  }
  const regimenes = {} as Record<Regime, number>;
  for (const regime of ORDER) {
    const file = files[regime];
    regimenes[regime] = file ? TABLES.reduce((total, { id }) => total + file.tablas[id].rows.length, 0) : 0;
  }
  return { tables, totales, regimenes };
}

