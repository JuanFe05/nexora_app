import type { DataTableColumn } from "@/components/shared/data-table";
import { ErrorCell, StatusBadge } from "./components/sync-cells";
import { counterColumns, executionLabels, formatTimestamp, formatWindowDate, scopeLabels } from "./sync-format";
import type { SyncRun } from "./sync-types";

export const historyColumns: DataTableColumn<SyncRun>[] = [
  { id: "id", header: "ID", cell: row => row.id },
  { id: "consulta", header: "Consulta", cell: row => scopeLabels[row.consulta] },
  { id: "tipo_ejecucion", header: "Tipo de ejecución", cell: row => executionLabels[row.tipo_ejecucion] },
  { id: "estado", header: "Estado", cell: row => <StatusBadge status={row.estado} /> },
  { id: "fecha_inicio_ventana", header: "Inicio de ventana", cell: row => formatWindowDate(row.fecha_inicio_ventana) },
  { id: "fecha_fin_ventana", header: "Fin de ventana", cell: row => formatWindowDate(row.fecha_fin_ventana) },
  { id: "iniciada_en", header: "Inicio de ejecución", cell: row => formatTimestamp(row.iniciada_en), className: "whitespace-nowrap" },
  { id: "finalizada_en", header: "Fin de ejecución", cell: row => formatTimestamp(row.finalizada_en), className: "whitespace-nowrap" },
  ...counterColumns.map(([id, header]) => ({ id, header, cell: (row: SyncRun) => row[id] })),
  { id: "mensaje_error", header: "Mensaje de error", cell: row => <ErrorCell message={row.mensaje_error} /> },
];
