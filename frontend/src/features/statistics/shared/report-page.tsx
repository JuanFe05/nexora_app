import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ColumnVisibilityMenu, DataTable, ExportMenu, usePagedQuery, type DataTableColumn, type PagedQueryParams } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { Card } from "@/components/ui/card";
import { ChartBarIcon } from "@/icons";
import { downloadBlob, type ExportColumn } from "@/lib/table-export";
import type { createReportApi } from "./report-api";
import { ReportFilters, type CatalogApi } from "./report-filters";
import { reportError } from "./report-utils";
import type { ReportFilters as Filters } from "./types";

export type ReportDefinition<TRow> = {
  idPrefix: string;
  /** Header icon; defaults to the bar chart. */
  icon?: ReactNode;
  title: string;
  description: string;
  filename: string;
  emptyTitle: string;
  /** Defaults to the existing three-filter form; Triaje opts out. */
  productLineFilter?: boolean;
  api: Omit<ReturnType<typeof createReportApi<TRow>>, "fetchProductLines"> & CatalogApi;
  columns: readonly (DataTableColumn<TRow> & { label: string })[];
  exportColumns: readonly ExportColumn[];
  defaultVisibleColumns: string[];
  searchable?: boolean;
  stableQueryLayout?: boolean;
};
const ignoreSearch = () => {};

/** Mounted only on Consultar: draft filters never trigger usePagedQuery. */
export function ReportResults<TRow>({ report, title = "Resultados", filters, visibleColumns, onVisibleColumnsChange, onLoadingChange, onStatusChange, onQuerySummaryChange }: {
  report: ReportDefinition<TRow>;
  /** Título de la tabla; por defecto «Resultados». */
  title?: string;
  filters: Filters;
  visibleColumns: string[];
  onVisibleColumnsChange: (value: string[]) => void;
  onLoadingChange?: (loading: boolean) => void;
  /** Reports the first real outcome of the query so callers can gate tabs on success. */
  onStatusChange?: (status: "loading" | "success" | "error") => void;
  /** Exposes the current server total and search to composed report exports. */
  onQuerySummaryChange?: (summary: { total: number; search: string }) => void;
}) {
  const fetcher = useCallback((params: PagedQueryParams) => report.api.fetchPage(filters, params), [report, filters]);
  const query = usePagedQuery({ fetcher, initialPageSize: 10 });
  const { loading } = query;
  useEffect(() => {
    onLoadingChange?.(loading);
    return () => onLoadingChange?.(false);
  }, [loading, onLoadingChange]);
  useEffect(() => {
    onStatusChange?.(loading ? "loading" : query.error ? "error" : "success");
  }, [loading, query.error, onStatusChange]);
  useEffect(() => {
    onQuerySummaryChange?.({ total: query.total, search: query.search });
  }, [onQuerySummaryChange, query.search, query.total]);
  return (
    <DataTable
      compact
      title={title}
      stableQueryLayout={report.stableQueryLayout}
      description={query.loading && !report.stableQueryLayout ? "Consultando registros…" : undefined}
      columns={report.columns.filter((column) => visibleColumns.includes(column.id))}
      rows={query.items}
      // These sources have no unique line id; stable server order plus absolute position identifies each read-only row.
      getRowId={(row) => query.items.indexOf(row) + (query.page - 1) * query.pageSize}
      loading={query.loading}
      error={query.error ? { message: reportError(query.error), onRetry: query.reload } : null}
      total={query.total}
      page={query.page}
      pageSize={query.pageSize}
      pageSizeOptions={[10, 25, 50, 100]}
      onPageChange={query.setPage}
      onPageSizeChange={query.setPageSize}
      search={report.searchable ? query.search : ""}
      onSearchChange={report.searchable ? query.setSearch : ignoreSearch}
      showSearch={Boolean(report.searchable)}
      headerAction={<>
        <ColumnVisibilityMenu columns={report.columns} value={visibleColumns} onChange={onVisibleColumnsChange} />
        <ExportMenu columns={report.exportColumns} visibleIds={visibleColumns} exportFile={async (columns, format, signal) => {
          const file = await report.api.download(filters, columns, format, signal, query.search);
          if (signal.aborted) return;
          downloadBlob(file, `${report.filename}_${filters.startDate}_${filters.endDate}.${format}`);
        }} disabled={query.loading || Boolean(query.error) || query.total === 0} />
      </>}
      emptyState={{ title: report.emptyTitle, description: "Prueba con otro período o modifica los filtros." }}
    />
  );
}

/** Definitions are module-level constants so pagination and catalog fetchers stay stable across renders. */
export function ReportPage<TRow>({ report }: { report: ReportDefinition<TRow> }) {
  const [applied, setApplied] = useState<{ filters: Filters; revision: number } | null>(null);
  const [visibleColumns, setVisibleColumns] = useState<string[]>(report.defaultVisibleColumns);
  const [consulting, setConsulting] = useState(false);
  return (
    <div className="min-w-0 space-y-6">
      <PageHeader icon={report.icon ?? <ChartBarIcon />} title={report.title} description={report.description} />
      <ReportFilters idPrefix={report.idPrefix} api={report.api} productLineFilter={report.productLineFilter} consulting={consulting} hasResults={Boolean(applied)} onConsult={(filters) => setApplied((current) => ({ filters, revision: (current?.revision ?? 0) + 1 }))} onClear={() => setApplied(null)} />
      {applied ? <ReportResults key={applied.revision} report={report} filters={applied.filters} visibleColumns={visibleColumns} onVisibleColumnsChange={setVisibleColumns} onLoadingChange={setConsulting} /> : (
        <Card>
          <h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">Resultados</h2>
          <p className="text-sm text-gray-500 dark:text-gray-400">Selecciona un período y presiona Consultar.</p>
        </Card>
      )}
    </div>
  );
}
