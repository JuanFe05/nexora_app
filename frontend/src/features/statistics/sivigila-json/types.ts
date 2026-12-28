export type Regime = "subsidiado" | "contributivo";

export type ImportedFile = {
  nombre: string;
  tamano: number;
  num_documento_id_obligado: string;
  num_factura: string;
  total_usuarios: number;
  importado_en: string;
  expira_en: string;
};

export type ImportStatus = Record<Regime, ImportedFile | null>;

export type TableId = "transaccion" | "usuarios" | "consultas" | "procedimientos";
export type ProcessedTable = { columns: { id: string; label: string; type: "text" }[]; rows: Record<string, unknown>[] };
export type ProcessedData = Record<TableId, ProcessedTable> & { totales: Record<TableId, number>; archivos: ImportStatus; regimenes: Record<Regime, number> };
