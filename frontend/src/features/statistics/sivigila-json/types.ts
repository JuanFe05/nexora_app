export type OriginalDocument = Record<string, unknown>;
export type ReconciliationDetail = {
  regimen: Regime; archivo: string; usuario_indice: number; tipo: "consultas" | "procedimientos"; servicio_indice: number; fila: number;
  cups_id_dia_mes: string; cups: string; documento: string; dia: string; mes: string;
  estado: "actualizado" | "sin_coincidencia" | "ambiguo" | "sede_no_configurada"; sede: string | null;
  cod_prestador_anterior: string | null; cod_prestador_nuevo: string | null;
};
export type Reconciliation = {
  resumen: { total_importados: number; encontrados: number; actualizados: number; sin_coincidencia: number; ambiguos: number; sedes_no_configuradas: number };
  detalle: ReconciliationDetail[];
};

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
