import { useCallback, useEffect, useRef, useState } from "react";
import { ColumnVisibilityMenu, DataTable, ExportMenu, type DataTableColumn } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsList, TabsPanel, TabsTrigger } from "@/components/ui/tabs";
import { ApiError } from "@/lib/http/api-error";
import { downloadBlob, ExportError, type ExportColumn, type ExportFormat } from "@/lib/table-export";
import { BriefcaseIcon } from "@/icons";

import { uploadSerLaboral } from "@/features/statistics/general-consumption/api/ser-laboral-upload";
import type { GeneralConsumptionRow, SerLaboralReport } from "@/features/statistics/general-consumption/types";
import { ReportFilters } from "../../shared/report-filters";
import { ReportResults, type ReportDefinition } from "../../shared/report-page";
import type { ReportFilters as Filters } from "../../shared/types";
import { managementSecretariatApi } from "../api/management-secretariat-api";
import { managementSecretariatColumns, managementSecretariatExportColumns, managementSecretariatVisibleColumns, type ManagementSecretariatRow } from "../columns";

const report: ReportDefinition<ManagementSecretariatRow> = {
  idPrefix: "management-secretariat-invoices",
  icon: <BriefcaseIcon />,
  title: "Facturas Detalladas",
  description: "Consulta las facturas detalladas del sistema para Secretaría Gerencia.",
  filename: "secretaria-gerencia-facturas-detalladas",
  emptyTitle: "No hay facturas detalladas para este período.",
  api: managementSecretariatApi,
  columns: managementSecretariatColumns,
  exportColumns: managementSecretariatExportColumns,
  defaultVisibleColumns: managementSecretariatVisibleColumns,
  searchable: true,
};

const unifiedExportColumns: ExportColumn[] = managementSecretariatExportColumns;

type FacturasStatus = "idle" | "loading" | "success" | "error";
type ResultTab = "facturas" | "ser-laboral";

/** Tabla Ser Laboral proyectada al contrato de 30 columnas de Secretaría Gerencia. */
function SerLaboralResults({ rows, visible, onVisibleChange }: {
  rows: GeneralConsumptionRow[];
  visible: string[];
  onVisibleChange: (columns: string[]) => void;
}) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const start = (page - 1) * pageSize;
  const pageRows = rows.slice(start, start + pageSize).map((row) => ({
    ...row,
    nmro_dcto: row.cnsctvo_dcto ?? null,
    factura: null,
  })) as unknown as ManagementSecretariatRow[];
  const columns: DataTableColumn<ManagementSecretariatRow>[] = managementSecretariatColumns.filter((column) => visible.includes(column.id));
  return (
    <DataTable
      compact
      title="Ser Laboral"
      columns={columns}
      rows={pageRows}
      getRowId={(row) => start + pageRows.indexOf(row)}
      loading={false}
      total={rows.length}
      page={page}
      pageSize={pageSize}
      pageSizeOptions={[10, 25, 50, 100]}
      onPageChange={setPage}
      onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
      search=""
      onSearchChange={() => {}}
      showSearch={false}
      headerAction={<ColumnVisibilityMenu columns={managementSecretariatColumns} value={visible} onChange={onVisibleChange} />}
      emptyState={{ title: "No hay registros de Ser Laboral.", description: "El archivo procesado no contiene filas para mostrar." }}
    />
  );
}

export default function ManagementSecretariatPage() {
  const [applied, setApplied] = useState<{ filters: Filters; revision: number } | null>(null);
  const [facturasStatus, setFacturasStatus] = useState<FacturasStatus>("idle");
  const [tab, setTab] = useState<ResultTab>("facturas");
  const [visibleFacturas, setVisibleFacturas] = useState<string[]>(managementSecretariatVisibleColumns);
  const [facturasSummary, setFacturasSummary] = useState({ total: 0, search: "" });
  const [serLaboral, setSerLaboral] = useState<SerLaboralReport | null>(null);
  const serLaboralRef = useRef<SerLaboralReport | null>(null);
  const serLaboralGeneration = useRef(0);
  const [visibleSerLaboral, setVisibleSerLaboral] = useState<string[]>(managementSecretariatVisibleColumns);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const uploadController = useRef<AbortController | null>(null);

  useEffect(() => () => uploadController.current?.abort(), []);

  const facturasReady = facturasStatus === "success";
  const serReady = serLaboral !== null;
  const hasResults = Boolean(applied) || serReady;
  // Ninguna pestaña existe hasta que su proceso termina bien; si solo una existe, esa queda activa.
  const activeTab: ResultTab = (tab === "facturas" && facturasReady) || (tab === "ser-laboral" && serReady)
    ? tab
    : facturasReady ? "facturas" : "ser-laboral";

  const onFacturasStatus = useCallback((status: FacturasStatus) => {
    setFacturasStatus(status);
    if (status === "success") setTab("facturas");
  }, []);
  const onFacturasSummary = useCallback((summary: { total: number; search: string }) => {
    setFacturasSummary(summary);
  }, []);

  function updateSerLaboral(result: SerLaboralReport | null) {
    serLaboralRef.current = result;
    setSerLaboral(result);
  }

  function consult(filters: Filters) {
    setFacturasStatus("loading");
    setFacturasSummary({ total: 0, search: "" });
    setApplied((current) => ({ filters, revision: (current?.revision ?? 0) + 1 }));
  }

  function clearResults() {
    serLaboralGeneration.current += 1;
    uploadController.current?.abort();
    uploadController.current = null;
    setUploading(false);
    setUploadError("");
    updateSerLaboral(null);
    if (fileInput.current) fileInput.current.value = "";
    setApplied(null);
    setFacturasStatus("idle");
    setFacturasSummary({ total: 0, search: "" });
    setTab("facturas");
  }

  async function exportUnified(
    columns: readonly ExportColumn[],
    format: ExportFormat,
    signal: AbortSignal,
  ) {
    if (!applied || !serLaboral) return;
    const token = serLaboral.ser_laboral_id;
    const generation = serLaboralGeneration.current;
    let file: Blob;
    try {
      file = await managementSecretariatApi.downloadUnified(
        applied.filters,
        columns,
        format,
        signal,
        token,
        facturasSummary.search,
      );
    } catch (error) {
      if (!signal.aborted && error instanceof ApiError && error.status === 410) {
        if (generation !== serLaboralGeneration.current || serLaboralRef.current?.ser_laboral_id !== token) return;
        updateSerLaboral(null);
        setUploadError("El archivo de Ser Laboral expiró; cárgalo de nuevo.");
        throw new ExportError("El archivo de Ser Laboral expiró; cárgalo de nuevo.");
      }
      throw error;
    }
    if (!signal.aborted) {
      downloadBlob(
        file,
        `secretaria-gerencia-unificado_${applied.filters.startDate}_${applied.filters.endDate}.${format}`,
      );
    }
  }

  async function upload(file: File) {
    const generation = ++serLaboralGeneration.current;
    const controller = new AbortController();
    uploadController.current?.abort();
    uploadController.current = controller;
    setUploading(true);
    setUploadError("");
    try {
      const result = await uploadSerLaboral(file, controller.signal, managementSecretariatApi.serLaboralUploadPath);
      if (!controller.signal.aborted && generation === serLaboralGeneration.current) {
        updateSerLaboral(result);
        setTab("ser-laboral");
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        setUploadError(error instanceof ApiError && (error.status === 422 || error.status === 413)
          ? error.message
          : "No se pudo cargar el CSV Ser Laboral. Intenta de nuevo.");
      }
    } finally {
      if (uploadController.current === controller) {
        uploadController.current = null;
        setUploading(false);
      }
    }
  }

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader icon={<BriefcaseIcon />} title="Secretaría Gerencia" description="Consulta las Facturas Detalladas del sistema y administra la fuente Ser Laboral de forma independiente." />
      <ReportFilters
        idPrefix={report.idPrefix}
        api={report.api}
        productLineFilter={false}
        consulting={facturasStatus === "loading"}
        hasResults={hasResults || uploading || Boolean(uploadError)}
        onConsult={consult}
        onClear={clearResults}
        beforeConsult={
          <>
            <Button type="button" className="min-w-36" disabled={uploading} aria-busy={uploading} onClick={() => fileInput.current?.click()}>
              {uploading && <Spinner aria-hidden="true" role="presentation" />}
              {uploading ? "Cargando CSV…" : "Cargar CSV Ser Laboral"}
            </Button>
            <input ref={fileInput} type="file" accept=".csv" aria-label="Archivo CSV Ser Laboral" hidden disabled={uploading} onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void upload(file);
            }} />
          </>
        }
      />
      {uploadError && <p role="alert" className="text-sm text-error-600 dark:text-error-400">{uploadError}</p>}
      {(facturasReady || serReady) && (
        <section aria-label="Exportación de datos unidos" className="flex flex-wrap items-center justify-end gap-3 rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-white/3">
          <p className="text-sm text-gray-500 dark:text-gray-400">Incluye Facturas Detalladas + Ser Laboral en un solo archivo.</p>
          <ExportMenu
            key={serLaboral?.ser_laboral_id}
            label="Exportar datos unidos"
            columns={unifiedExportColumns}
            visibleIds={[...new Set([...visibleFacturas, ...visibleSerLaboral])]}
            disabled={!facturasReady || !serReady || uploading || facturasSummary.total + (serLaboral?.total ?? 0) === 0}
            exportFile={exportUnified}
          />
        </section>
      )}
      {facturasStatus === "error" && activeTab !== "facturas" && <p role="alert" className="text-sm text-error-600 dark:text-error-400">No se pudo consultar Facturas Detalladas. Intenta de nuevo.</p>}
      <Card>
        <h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">Resultados</h2>
        {!hasResults ? <p className="text-sm text-gray-500 dark:text-gray-400">Selecciona un período y presiona Consultar.</p> : (
        <Tabs value={activeTab} onValueChange={(value) => setTab(value as ResultTab)} className="min-w-0">
          {(facturasReady || serReady) && (
            <TabsList aria-label="Pestañas de Secretaría Gerencia">
              {facturasReady && <TabsTrigger value="facturas">Facturas Detalladas<span className="ml-2 rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600 dark:bg-white/10 dark:text-gray-300">{facturasSummary.total}</span></TabsTrigger>}
              {serReady && <TabsTrigger value="ser-laboral">Ser Laboral<span className="ml-2 rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600 dark:bg-white/10 dark:text-gray-300">{serLaboral.total}</span></TabsTrigger>}
            </TabsList>
          )}
          {/* keepMounted conserva la consulta y su paginación al cambiar de pestaña. */}
          <TabsPanel value="facturas" keepMounted>
            {applied && (
              <ReportResults
                key={applied.revision}
                report={report}
                title="Facturas Detalladas"
                filters={applied.filters}
                visibleColumns={visibleFacturas}
                onVisibleColumnsChange={setVisibleFacturas}
                onStatusChange={onFacturasStatus}
                onQuerySummaryChange={onFacturasSummary}
              />
            )}
          </TabsPanel>
          <TabsPanel value="ser-laboral" keepMounted>
            {serLaboral && (
              <div className="min-w-0 space-y-4">
                <div role="status" className="text-sm text-gray-600 dark:text-gray-300">
                  <p>Total: {serLaboral.total} · Omitidas: {serLaboral.omitidas}</p>
                  {serLaboral.advertencias.length > 0 && <ul className="mt-2 list-disc pl-5">{serLaboral.advertencias.map((warning, index) => <li key={`${index}-${warning}`}>{warning}</li>)}</ul>}
                </div>
                <SerLaboralResults key={serLaboral.ser_laboral_id} rows={serLaboral.filas} visible={visibleSerLaboral} onVisibleChange={setVisibleSerLaboral} />
              </div>
            )}
          </TabsPanel>
        </Tabs>
        )}
      </Card>
    </div>
  );
}
