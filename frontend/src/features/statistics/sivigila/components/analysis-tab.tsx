import { useEffect, useRef, useState } from "react";
import { useNotifyError } from "@/components/shared/toast/use-error-toast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableContainer, TableHeader, TableRow } from "@/components/ui/table";
import { Spinner } from "@/components/ui/spinner";
import { downloadBlob } from "@/lib/table-export";
import { cn } from "@/utils";
import { sivigilaApi } from "../api/sivigila-api";
import type { AnalysisTable, SivigilaReport } from "../types";

const numberFormat = new Intl.NumberFormat("es-CO");
const cell = "text-end tabular-nums whitespace-nowrap";

/** Hoja estadística: columna de etiqueta, una columna por grupo de edad y una columna Total resaltada. */
export function AnalysisTableView({ table, totalRowIndexes, id }: { table: AnalysisTable; totalRowIndexes?: number[]; id: string }) {
  return (
    <Card className="min-w-0 space-y-4">
      <TableContainer>
        <Table aria-label={table.titulo} id={id} className="min-w-max">
          <TableHeader>
            <TableRow>
              <TableCell isHeader className="sticky left-0 z-10 min-w-56 bg-white dark:bg-gray-900">{table.titulo}</TableCell>
              {table.columnas.map((column) => <TableCell key={column} isHeader className="text-end">{column}</TableCell>)}
              <TableCell isHeader className="bg-brand-50 text-end text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">Total</TableCell>
            </TableRow>
          </TableHeader>
          <TableBody>
            {table.filas.map((row, index) => {
              const emphasised = totalRowIndexes?.includes(index);
              return (
                <TableRow key={row.etiqueta} className={cn(emphasised && "bg-gray-50 font-semibold text-gray-900 dark:bg-white/[0.04] dark:text-white/90")}>
                  <TableCell rowHeader className={cn("sticky left-0 z-10", emphasised ? "bg-gray-50 dark:bg-gray-900" : "bg-white dark:bg-gray-900")}>{row.etiqueta}</TableCell>
                  {row.valores.map((value, valueIndex) => <TableCell key={table.columnas[valueIndex]} className={cn(cell, value === 0 && !emphasised && "text-gray-400 dark:text-gray-500")}>{numberFormat.format(value)}</TableCell>)}
                  <TableCell className={cn(cell, "bg-brand-50/60 font-semibold text-brand-700 dark:bg-brand-500/10 dark:text-brand-300")}>{numberFormat.format(row.total)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableContainer>
    </Card>
  );
}

type ExportKind = "pdf" | "xlsx";

function fileBase(title: string) {
  return title.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "NOTIFICACION";
}

/** Ambos botones exportan el mismo resultado procesado que se muestra abajo; el backend no vuelve a consultar SQL Server. */
export function SivigilaExportActions({ report, disabled = false }: { report: SivigilaReport | null; disabled?: boolean }) {
  const [exporting, setExporting] = useState<ExportKind | null>(null);
  const notifyError = useNotifyError();
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  async function run(kind: ExportKind) {
    if (!report || disabled || controller.current) return;
    const abort = new AbortController();
    controller.current = abort;
    setExporting(kind);
    try {
      const file = kind === "pdf" ? await sivigilaApi.exportAnalysisPdf(report, abort.signal) : await sivigilaApi.exportWorkbook(report, abort.signal);
      if (!abort.signal.aborted) downloadBlob(file, `${fileBase(report.titulo)}.${kind}`);
    } catch {
      if (!abort.signal.aborted) notifyError("No se pudo exportar la información. Intenta de nuevo.");
    } finally {
      if (controller.current === abort) {
        controller.current = null;
        setExporting(null);
      }
    }
  }
  return (
    <div className="flex flex-wrap items-center justify-end gap-3">
      <Button type="button" variant="outline" onClick={() => void run("pdf")} disabled={disabled || !report || exporting !== null} aria-busy={exporting === "pdf"}>
        {exporting === "pdf" && <Spinner aria-hidden="true" role="presentation" />}
        {exporting === "pdf" ? "Exportando PDF…" : "Exportar a PDF"}
      </Button>
      <Button type="button" variant="outline" onClick={() => void run("xlsx")} disabled={disabled || !report || exporting !== null} aria-busy={exporting === "xlsx"}>
        {exporting === "xlsx" && <Spinner aria-hidden="true" role="presentation" />}
        {exporting === "xlsx" ? "Exportando Excel…" : "Exportar a Excel"}
      </Button>
    </div>
  );
}

export function AnalysisTab({ report, showHeader = true }: { report: SivigilaReport; showHeader?: boolean }) {
  return (
    <div className="min-w-0 space-y-6">
      {showHeader && <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">Resultados</h2>
        <SivigilaExportActions report={report} />
      </div>}
      <Card className="text-center">
        <h2 className="text-xl font-bold tracking-wide text-gray-800 dark:text-white/90">{report.titulo}</h2>
        <p className="text-sm font-semibold tracking-wider text-brand-600 dark:text-brand-400">{report.subtitulo}</p>
      </Card>
      {report.advertencias.length > 0 && (
        <div role="status" className="rounded-lg border border-warning-200 bg-warning-50 p-4 text-sm text-warning-700 dark:border-warning-500/30 dark:bg-warning-500/10 dark:text-warning-400">
          <p className="font-medium">Validaciones del procesamiento</p>
          <ul className="mt-1 list-disc pl-5">{report.advertencias.map((warning) => <li key={warning}>{warning}</li>)}</ul>
        </div>
      )}
      <AnalysisTableView id="sivigila-ira" table={report.ira} />
      <AnalysisTableView id="sivigila-eda" table={report.eda} totalRowIndexes={[report.eda.filas.length - 1]} />
    </div>
  );
}
