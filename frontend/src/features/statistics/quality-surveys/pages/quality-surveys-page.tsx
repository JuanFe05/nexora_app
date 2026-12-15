import { useEffect, useRef, useState } from "react";
import { useNotifyError } from "@/components/shared/toast/use-error-toast";
import { DEFAULT_PAGE_SIZE, ColumnVisibilityMenu, DataTable } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown";
import { Spinner } from "@/components/ui/spinner";
import { CheckIcon, ChevronDownIcon } from "@/icons";
import { downloadBlob } from "@/lib/table-export";
import { reportExportColumns } from "../../shared/report-columns";
import { ReportFilters } from "../../shared/report-filters";
import { reportError } from "../../shared/report-utils";
import type { ReportFilters as Filters } from "../../shared/types";
import { qualitySurveysApi, type QualitySurveysFormat, type QualitySurveysReport } from "../api/quality-surveys-api";
import { qualitySurveyColumns } from "../columns";

const allColumnIds: string[] = qualitySurveyColumns.map(({ id }) => id);
const columnsById = new Map<string, (typeof qualitySurveyColumns)[number]>(qualitySurveyColumns.map((column) => [column.id, column]));
const formats = [["csv", "CSV"], ["xlsx", "Excel (.xlsx)"]] as const;

type State = { status: "idle" | "loading" } | { status: "error"; message: string } | { status: "ready"; report: QualitySurveysReport };

const emptyReport: QualitySurveysReport = { rows: [], total: 0 };
const ignoreSearch = () => {};

function SurveyResults({ report, filters, loading, error }: {
  report: QualitySurveysReport;
  filters: Filters;
  loading: boolean;
  error: { message: string; onRetry: () => void } | null;
}) {
  const [visible, setVisible] = useState(allColumnIds);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [exporting, setExporting] = useState(false);
  const notifyError = useNotifyError();
  const exportController = useRef<AbortController | null>(null);
  useEffect(() => () => exportController.current?.abort(), []);

  const columns = visible.flatMap((id) => {
    const column = columnsById.get(id);
    return column ? [column] : [];
  });
  const start = (page - 1) * pageSize;
  const pageRows = report.rows.slice(start, start + pageSize);

  async function exportData(format: QualitySurveysFormat) {
    if (exportController.current) return;
    const controller = new AbortController();
    exportController.current = controller;
    setExporting(true);
    try {
      const file = await qualitySurveysApi.download(filters, reportExportColumns(columns), format, controller.signal);
      if (!controller.signal.aborted) {
        downloadBlob(file, `encuestas-de-calidad_${filters.startDate}_${filters.endDate}.${format}`);
      }
    } catch {
      if (!controller.signal.aborted) notifyError("No se pudo exportar la información. Intenta de nuevo.");
    } finally {
      exportController.current = null;
      if (!controller.signal.aborted) setExporting(false);
    }
  }

  return (
    <DataTable
      title="Resultados"
      description="La descarga usa los filtros aplicados y las columnas visibles."
      columns={columns}
      rows={pageRows}
      getRowId={(row) => start + pageRows.indexOf(row)}
      loading={loading}
      stableQueryLayout
      error={error}
      total={report.total}
      page={page}
      pageSize={pageSize}
      onPageChange={setPage}
      onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
      search=""
      onSearchChange={ignoreSearch}
      showSearch={false}
      emptyState={{ title: "No hay encuestas de calidad para este período.", description: "Prueba con otro período o modifica los filtros." }}
      headerAction={<>
        <ColumnVisibilityMenu columns={qualitySurveyColumns} value={visible} onChange={setVisible} />
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button type="button" variant="outline" disabled={!report.rows.length || exporting} aria-busy={exporting} />}>
            {exporting ? "Exportando…" : "Exportar"}
            {exporting ? <Spinner aria-hidden="true" role="presentation" /> : <ChevronDownIcon aria-hidden="true" className="size-4" />}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {formats.map(([format, label]) => <DropdownMenuItem key={format} onClick={() => void exportData(format)}>{label}</DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu>
      </>}
    />
  );
}

export default function QualitySurveysPage() {
  const [applied, setApplied] = useState<{ filters: Filters; revision: number } | null>(null);
  const [state, setState] = useState<State>({ status: "idle" });
  const consulting = state.status === "loading";

  useEffect(() => {
    if (!applied) return;
    const controller = new AbortController();
    qualitySurveysApi.fetchReport(applied.filters, controller.signal)
      .then((report) => { if (!controller.signal.aborted) setState({ status: "ready", report }); })
      .catch((error: Error) => { if (!controller.signal.aborted) setState({ status: "error", message: reportError(error) }); });
    return () => controller.abort();
  }, [applied]);

  function consult(filters: Filters) {
    setState({ status: "loading" });
    setApplied((current) => ({ filters, revision: (current?.revision ?? 0) + 1 }));
  }

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader icon={<CheckIcon />} title="Encuestas de Calidad" description="Consulta y exporta los registros de Facturas Detalladas y Admisiones en un mismo período." />
      <ReportFilters idPrefix="quality-surveys" api={qualitySurveysApi} productLineFilter={false} consulting={consulting} hasResults={Boolean(applied)} onConsult={consult} onClear={() => { setApplied(null); setState({ status: "idle" }); }} />
      {state.status === "idle" && <Card><h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">Resultados</h2><p className="text-sm text-gray-500 dark:text-gray-400">Selecciona un período y presiona Consultar.</p></Card>}
      {applied && <SurveyResults
        key={applied.revision}
        report={state.status === "ready" ? state.report : emptyReport}
        filters={applied.filters}
        loading={consulting}
        error={state.status === "error" ? { message: state.message, onRetry: () => consult(applied.filters) } : null}
      />}
    </div>
  );
}
