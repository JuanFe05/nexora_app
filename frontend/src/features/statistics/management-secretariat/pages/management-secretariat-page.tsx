import { useCallback, useEffect, useRef, useState } from "react";
import { ColumnVisibilityMenu, DataTable, type DataTableColumn } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsList, TabsPanel, TabsTrigger } from "@/components/ui/tabs";
import { ApiError } from "@/lib/http/api-error";
import { BriefcaseIcon } from "@/icons";
import { defaultConsumptionColumns, generalConsumptionColumns } from "@/features/statistics/general-consumption/columns";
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

type FacturasStatus = "idle" | "loading" | "success" | "error";
type ResultTab = "facturas" | "ser-laboral";

/** Página sin tabla de exportación propia: Ser Laboral conserva Consumo General (ya validado) con paginación local. */
function SerLaboralResults({ rows, visible, onVisibleChange }: {
  rows: GeneralConsumptionRow[];
  visible: string[];
  onVisibleChange: (columns: string[]) => void;
}) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const start = (page - 1) * pageSize;
  const pageRows = rows.slice(start, start + pageSize);
  const columns: DataTableColumn<GeneralConsumptionRow>[] = generalConsumptionColumns.filter((column) => visible.includes(column.id));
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
      headerAction={<ColumnVisibilityMenu columns={generalConsumptionColumns} value={visible} onChange={onVisibleChange} />}
      emptyState={{ title: "No hay registros de Ser Laboral.", description: "El archivo procesado no contiene filas para mostrar." }}
    />
  );
}

export default function ManagementSecretariatPage() {
  const [applied, setApplied] = useState<{ filters: Filters; revision: number } | null>(null);
  const [facturasStatus, setFacturasStatus] = useState<FacturasStatus>("idle");
  const [tab, setTab] = useState<ResultTab>("facturas");
  const [visibleFacturas, setVisibleFacturas] = useState<string[]>(managementSecretariatVisibleColumns);
  const [serLaboral, setSerLaboral] = useState<SerLaboralReport | null>(null);
  const [visibleSerLaboral, setVisibleSerLaboral] = useState<string[]>(defaultConsumptionColumns);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const uploadController = useRef<AbortController | null>(null);

  useEffect(() => () => uploadController.current?.abort(), []);

  const facturasReady = facturasStatus === "success";
  const serReady = serLaboral !== null;
  const hasResults = Boolean(applied);
  // Ninguna pestaña existe hasta que su proceso termina bien; si solo una existe, esa queda activa.
  const activeTab: ResultTab = (tab === "facturas" && facturasReady) || (tab === "ser-laboral" && serReady)
    ? tab
    : facturasReady ? "facturas" : "ser-laboral";

  const onFacturasStatus = useCallback((status: FacturasStatus) => {
    setFacturasStatus(status);
    if (status === "success") setTab("facturas");
  }, []);

  function consult(filters: Filters) {
    setFacturasStatus("loading");
    setApplied((current) => ({ filters, revision: (current?.revision ?? 0) + 1 }));
  }

  function clearConsultation() {
    setApplied(null);
    setFacturasStatus("idle");
  }

  async function upload(file: File) {
    const controller = new AbortController();
    uploadController.current?.abort();
    uploadController.current = controller;
    setUploading(true);
    setUploadError("");
    try {
      const result = await uploadSerLaboral(file, controller.signal);
      if (!controller.signal.aborted) {
        setSerLaboral(result);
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
        consulting={facturasStatus === "loading"}
        hasResults={hasResults}
        onConsult={consult}
        onClear={clearConsultation}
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
      {facturasStatus === "error" && activeTab !== "facturas" && <p role="alert" className="text-sm text-error-600 dark:text-error-400">No se pudo consultar Facturas Detalladas. Intenta de nuevo.</p>}
      <Card>
        <h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">Resultados</h2>
        {!(hasResults || serReady) ? <p className="text-sm text-gray-500 dark:text-gray-400">Selecciona un período y presiona Consultar.</p> : (
        <Tabs value={activeTab} onValueChange={(value) => setTab(value as ResultTab)} className="min-w-0">
          {(facturasReady || serReady) && (
            <TabsList aria-label="Pestañas de Secretaría Gerencia">
              {facturasReady && <TabsTrigger value="facturas">Facturas Detalladas</TabsTrigger>}
              {serReady && <TabsTrigger value="ser-laboral">Ser Laboral</TabsTrigger>}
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
