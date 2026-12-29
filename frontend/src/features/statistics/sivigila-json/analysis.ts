import type { ReconciliationDetail } from "./types";

/** One row of the Análisis table; a sede row or the Total general row. */
export type AnalysisRow = {
  sede: string;
  transacciones: number;
  usuarios: number;
  consultas: number;
  procedimientos: number;
  contributivo: number;
  subsidiado: number;
  total: number;
};

export const ANALYSIS_COLUMNS = [
  { id: "sede", label: "Sede", type: "text" as const },
  { id: "transacciones", label: "Transacciones", type: "number" as const },
  { id: "usuarios", label: "Usuarios", type: "number" as const },
  { id: "consultas", label: "Consultas", type: "number" as const },
  { id: "procedimientos", label: "Procedimientos", type: "number" as const },
  { id: "contributivo", label: "Contributivo", type: "number" as const },
  { id: "subsidiado", label: "Subsidiado", type: "number" as const },
  { id: "total", label: "Total", type: "number" as const },
];

const NO_SITE = "Sin sede";
const TOTAL_LABEL = "Total general";

type Accumulator = { files: Set<string>; users: Set<string>; consultas: number; procedimientos: number; contributivo: number; subsidiado: number };

/**
 * Summarizes the reconciliation details by sede.
 * Transacciones = distinct JSON files (one factura each) with services in the sede.
 * Usuarios = distinct users (file + user index) with services in the sede.
 * Consultas/Procedimientos/Contributivo/Subsidiado = service rows; Total = Consultas + Procedimientos.
 */
export function summarizeBySite(details: ReconciliationDetail[]): AnalysisRow[] {
  const groups = new Map<string, Accumulator>();
  for (const detail of details) {
    const sede = detail.sede?.trim() || NO_SITE;
    let group = groups.get(sede);
    if (!group) {
      group = { files: new Set(), users: new Set(), consultas: 0, procedimientos: 0, contributivo: 0, subsidiado: 0 };
      groups.set(sede, group);
    }
    group.files.add(`${detail.regimen}|${detail.archivo}`);
    group.users.add(`${detail.regimen}|${detail.archivo}|${detail.usuario_indice}`);
    if (detail.tipo === "consultas") group.consultas += 1;
    else group.procedimientos += 1;
    if (detail.regimen === "contributivo") group.contributivo += 1;
    else group.subsidiado += 1;
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b, "es"))
    .map(([sede, group]) => ({
      sede,
      transacciones: group.files.size,
      usuarios: group.users.size,
      consultas: group.consultas,
      procedimientos: group.procedimientos,
      contributivo: group.contributivo,
      subsidiado: group.subsidiado,
      total: group.consultas + group.procedimientos,
    }));
}

/** Appends the Total general row: the sum of each numeric column. */
export function withTotal(rows: AnalysisRow[]): AnalysisRow[] {
  const sum = (key: Exclude<keyof AnalysisRow, "sede">) => rows.reduce((acc, row) => acc + row[key], 0);
  const total: AnalysisRow = {
    sede: TOTAL_LABEL,
    transacciones: sum("transacciones"),
    usuarios: sum("usuarios"),
    consultas: sum("consultas"),
    procedimientos: sum("procedimientos"),
    contributivo: sum("contributivo"),
    subsidiado: sum("subsidiado"),
    total: sum("total"),
  };
  return [...rows, total];
}
