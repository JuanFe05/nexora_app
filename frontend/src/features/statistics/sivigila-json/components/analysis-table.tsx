import { useState } from "react";
import { ConsumptionTable } from "../../lab-consumption/components/consumption-table";
import { ANALYSIS_COLUMNS, type AnalysisRow } from "../analysis";

/** Análisis tab: summary by sede with a Total general row. Export is not offered here by design. */
export function AnalysisTable({ rows, revision }: { rows: AnalysisRow[]; revision: number }) {
  const [visible, setVisible] = useState(ANALYSIS_COLUMNS.map((column) => column.id));
  return <ConsumptionTable
    key={revision}
    title="Análisis por sede"
    rows={rows}
    columns={ANALYSIS_COLUMNS.map((column) => ({
      ...column,
      header: column.label,
      className: "whitespace-nowrap",
      cell: (row: unknown) => {
        const value = (row as Record<string, unknown>)[column.id];
        return value == null ? "" : String(value);
      },
    }))}
    visible={visible}
    onVisibleChange={setVisible}
    exportAction={null}
  />;
}
