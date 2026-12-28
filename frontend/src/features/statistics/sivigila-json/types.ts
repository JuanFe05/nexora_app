export type Regime = "subsidiado" | "contributivo";

export type TableId = "transaccion" | "usuarios" | "consultas" | "procedimientos";

export type ProcessedTable = {
  columns: { id: string; label: string; type: "text" }[];
  rows: Record<string, unknown>[];
};

/** Result of processing one JSON file. Lives only in the page's memory; the server keeps nothing. */
export type ProcessedFile = {
  regimen: Regime;
  nombre: string;
  tamano: number;
  num_factura: string;
  num_documento_id_obligado: string;
  total_usuarios: number;
  tablas: Record<TableId, ProcessedTable>;
};
