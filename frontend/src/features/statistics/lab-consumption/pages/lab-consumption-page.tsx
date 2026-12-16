import { useEffect, useRef, useState } from "react";
import { useErrorToast, useNotifyError } from "@/components/shared/toast/use-error-toast";
import { ExportMenu } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsPanel, TabsTrigger } from "@/components/ui/tabs";
import { FlaskIcon } from "@/icons";
import { ApiError } from "@/lib/http/api-error";
import { downloadBlob, type ExportColumn, type ExportFormat } from "@/lib/table-export";
import { reportError } from "../../shared/report-utils";
import type { ReportFilters } from "../../shared/types";
import { labConsumptionApi } from "../api/lab-consumption-api";
import { annarColumns, defaultAnnarColumns, defaultLabColumns, labColumns, labExportColumns } from "../columns";
import { AnalysisTab } from "../components/analysis-tab";
import { ConsumptionFilters } from "../components/consumption-filters";
import { ConsumptionTable } from "../components/consumption-table";
import { ImportDialog } from "../components/import-dialog";
import type { AnnarLabReport, LabConsumptionReport, SerLaboralReport } from "../types";
const TABS = [{ value: "analisis", label: "Análisis" }, { value: "facturas", label: "Facturas Detalladas" }, { value: "admisiones", label: "Admisiones" }, { value: "ser-laboral", label: "Ser Laboral" }, { value: "annar-lab", label: "Annar Lab" }];
type State = { status: "idle" | "loading" | "ready" } | { status: "error"; message: string };
export default function LabConsumptionPage() {
  const [applied, setApplied] = useState<{ filters: ReportFilters; revision: number } | null>(null);
  const [state, setState] = useState<State>({ status: "idle" });
  const [report, setReport] = useState<LabConsumptionReport | null>(null);
  const [serLaboral, setSerLaboral] = useState<SerLaboralReport | null>(null);
  const [annarLab, setAnnarLab] = useState<AnnarLabReport | null>(null);
  const [uploading, setUploading] = useState(false);
  const [importController, setImportController] = useState<AbortController | null>(null);
  const uploadController = useRef<AbortController | null>(null);
  const notifyError = useNotifyError();
  const [tab, setTab] = useState("analisis");
  const [visible, setVisible] = useState<string[]>(defaultLabColumns);
  const [annarVisible, setAnnarVisible] = useState<string[]>(defaultAnnarColumns);
  const ready = state.status === "ready";
  useEffect(() => {
    if (!applied) return;
    const controller = new AbortController();
    labConsumptionApi.fetchReport(applied.filters, controller.signal)
      .then((report) => { if (!controller.signal.aborted) { setReport(report); setState({ status: "ready" }); } })
      .catch((error: Error) => { if (!controller.signal.aborted) setState({ status: "error", message: reportError(error) }); });
    return () => controller.abort();
  }, [applied]);
  useEffect(() => () => uploadController.current?.abort(), []);
  function closeImport() {
    uploadController.current?.abort(); uploadController.current = null;
    setImportController(null); setUploading(false);
  }
  function discardImports() { closeImport(); setSerLaboral(null); setAnnarLab(null); }
  function consult(filters: ReportFilters) {
    // A query replaces only application results; successful imports keep their own lifecycle.
    closeImport();
    setTab("analisis"); setVisible(defaultLabColumns); setAnnarVisible(defaultAnnarColumns);
    setState({ status: "loading" });
    setApplied((current) => ({ filters, revision: (current?.revision ?? 0) + 1 }));
  }
  async function exportData(columns: readonly ExportColumn[], format: ExportFormat, signal: AbortSignal) {
    if (!applied) return;
    try {
      const tokens = { serLaboralId: serLaboral?.ser_laboral_id, annarLabId: annarLab?.annar_lab_id };
      const { file, name } = await labConsumptionApi.download(applied.filters, columns, format, signal, tokens);
      if (!signal.aborted) downloadBlob(file, name);
    } catch (error) {
      if (!signal.aborted && error instanceof ApiError && error.status === 410) {
        // A grouped export can reference either token; the response need not identify the expired one.
        setSerLaboral(null); setAnnarLab(null);
        const message = "Un archivo importado expiró; cárgalo de nuevo. Vuelve a importar Ser Laboral y ANNAR LAB.";
        notifyError(message);
        return;
      }
      throw error;
    }
  }
  function tableExport(count: number) {
    return <ExportMenu label="Exportar" columns={labExportColumns} visibleIds={visible} disabled={!ready || uploading || count === 0} exportFile={exportData} />;
  }
  const queryError = state.status === "error" && applied
    ? { message: state.message, onRetry: () => {
      // Retrying from an imported source returns to the application results.
      if (tab === "ser-laboral" || tab === "annar-lab") setTab("analisis");
      setState({ status: "loading" });
      setApplied({ ...applied });
    } }
    : null;
  const consulting = state.status === "loading";
  const importTabActive = tab === "ser-laboral" || tab === "annar-lab";
  useErrorToast(importTabActive ? queryError?.message : undefined);
  const hasResults = Boolean(report || consulting || queryError || serLaboral || annarLab);
  const facturas = queryError ? [] : report?.facturas ?? [];
  const admisiones = queryError ? [] : report?.admisiones ?? [];
  const facturasTable = <ConsumptionTable key={`facturas-${applied?.revision}`} title="Facturas Detalladas" rows={facturas} columns={labColumns} visible={visible} onVisibleChange={setVisible} exportAction={tableExport(facturas.length)} loading={consulting} error={queryError} />;
  return <div className="min-w-0 space-y-6">
    <PageHeader icon={<FlaskIcon />} title="Consumo de Laboratorio" description="Consulta y analiza el consumo de laboratorio del aplicativo, Ser Laboral y ANNAR LAB." />
    <ConsumptionFilters consulting={consulting} hasResults={Boolean(applied) || hasResults} beforeConsult={<Button type="button" size="lg" className="min-w-36" onClick={() => { if (uploading) return; const controller = new AbortController(); uploadController.current = controller; setImportController(controller); }}>Importar archivos</Button>} onConsult={consult} onClear={() => { discardImports(); setApplied(null); setReport(null); setState({ status: "idle" }); setTab("analisis"); }} />
    {importController && <ImportDialog controller={importController} onClose={closeImport} onPending={setUploading} onSerLaboral={(result) => { setSerLaboral(result); setTab("ser-laboral"); }} onAnnarLab={(result) => { setAnnarLab(result); setTab("annar-lab"); }} onSuccess={(value) => { closeImport(); setTab(value); }} />}
    {ready && <section aria-label="Exportación de datos unidos" className="flex flex-wrap items-center justify-end gap-3 rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-white/3">
      <ExportMenu key={applied?.revision ?? "idle"} label="Exportar datos unidos" columns={labExportColumns} visibleIds={visible} disabled={!ready || uploading} exportFile={exportData} />
    </section>}
    {hasResults && <div className="min-w-0 space-y-4">
      <h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">Resultados</h2>
      {queryError && importTabActive && <Button variant="outline" onClick={queryError.onRetry}>Reintentar</Button>}
      {!queryError && report && report.advertencias.length > 0 && <div role="status" className="rounded-lg border border-warning-200 bg-warning-50 p-4 text-sm text-warning-700 dark:border-warning-500/30 dark:bg-warning-500/10 dark:text-warning-400"><ul className="list-disc pl-5">{report.advertencias.map((warning, i) => <li key={`${i}-${warning}`}>{warning}</li>)}</ul></div>}
      <Tabs value={tab} onValueChange={(value) => setTab(String(value))} className="min-w-0">
        <TabsList aria-label="Pestañas de Consumo de Laboratorio">{TABS.map(({ value, label }) => <TabsTrigger key={value} value={value}>{label}{value !== "analisis" && <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600 dark:bg-white/10 dark:text-gray-300">{value === "facturas" ? (queryError ? 0 : report?.total_facturas ?? 0) : value === "admisiones" ? (queryError ? 0 : report?.total_admisiones ?? 0) : value === "ser-laboral" ? serLaboral?.total ?? 0 : annarLab?.total ?? 0}</span>}</TabsTrigger>)}</TabsList>
        <TabsPanel value="analisis" className="space-y-4">
          {(consulting || queryError || (ready && facturas.length === 0 && admisiones.length === 0)) && facturasTable}
          {!queryError && (report || !consulting) && <AnalysisTab facturas={facturas} admisiones={admisiones} serLaboral={serLaboral?.filas ?? []} annar={annarLab?.analisis_annar ?? []} />}
        </TabsPanel>
        <TabsPanel value="facturas">{facturasTable}</TabsPanel>
        <TabsPanel value="admisiones"><ConsumptionTable key={`admisiones-${applied?.revision}`} title="Admisiones" rows={admisiones} columns={labColumns} visible={visible} onVisibleChange={setVisible} exportAction={tableExport(admisiones.length)} loading={consulting} error={queryError} /></TabsPanel>
        <TabsPanel value="ser-laboral">{serLaboral ? <div className="space-y-4"><div role="status" className="text-sm text-gray-600 dark:text-gray-300"><p>Total: {serLaboral.total} · Omitidas: {serLaboral.omitidas}</p>{serLaboral.advertencias.map((warning, i) => <p key={`${i}-${warning}`}>{warning}</p>)}</div><ConsumptionTable key={serLaboral.ser_laboral_id} title="Ser Laboral" rows={serLaboral.filas} loading={consulting} columns={labColumns} visible={visible} onVisibleChange={setVisible} exportAction={tableExport(serLaboral.filas.length)} /></div> : (consulting || queryError) ? (
          <ConsumptionTable title="Ser Laboral" rows={[]} loading={consulting} columns={labColumns} visible={visible} onVisibleChange={setVisible} exportAction={tableExport(0)} emptyTitle="Importa un CSV Ser Laboral para ver los registros." />
        ) : <Card><p className="text-sm text-gray-500 dark:text-gray-400">Importa un CSV Ser Laboral para ver los registros.</p></Card>}</TabsPanel>
        <TabsPanel value="annar-lab">{annarLab ? <div className="space-y-4"><div role="status" className="text-sm text-gray-600 dark:text-gray-300"><p>Total: {annarLab.total}</p>{annarLab.advertencias.map((warning, i) => <p key={`${i}-${warning}`}>{warning}</p>)}</div><ConsumptionTable key={annarLab.annar_lab_id} title="Annar Lab" rows={annarLab.filas} loading={consulting} columns={annarColumns} visible={annarVisible} onVisibleChange={setAnnarVisible} exportAction={tableExport(annarLab.filas.length)} /></div> : (consulting || queryError) ? (
          <ConsumptionTable title="Annar Lab" rows={[]} loading={consulting} columns={annarColumns} visible={annarVisible} onVisibleChange={setAnnarVisible} exportAction={tableExport(0)} emptyTitle="Importa un archivo ANNAR LAB para ver los registros." />
        ) : <Card><p className="text-sm text-gray-500 dark:text-gray-400">Importa un archivo ANNAR LAB para ver los registros.</p></Card>}</TabsPanel>
      </Tabs>
    </div>}
    {state.status === "idle" && !hasResults && <Card><h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">Resultados</h2><p className="text-sm text-gray-500 dark:text-gray-400">Selecciona un período y presiona Consultar.</p></Card>}
  </div>;
}
