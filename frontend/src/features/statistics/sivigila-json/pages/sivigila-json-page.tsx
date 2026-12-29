import { useEffect, useMemo, useRef, useState } from "react";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { EmptyCard } from "@/components/shared/empty-card";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsPanel, TabsTrigger } from "@/components/ui/tabs";
import { PulseIcon } from "@/icons";
import { downloadBlob, ExportError } from "@/lib/table-export";
import { ConsumptionTable } from "../../lab-consumption/components/consumption-table";
import { sivigilaJsonApi } from "../api/sivigila-json-api";
import { ImportDialog } from "../components/import-dialog";
import { TITLE } from "../regimes";
import { consolidate, ORDER, TABLES } from "../consolidate";
import { summarizeBySite, withTotal } from "../analysis";
import { AnalysisTable } from "../components/analysis-table";
import { ExportPanel } from "../components/export-panel";
import { createZip } from "../zip";
import { unifiedSections } from "../unified-export";
import { jsonDownloadEntries } from "../json-download";
import { columnWidthClass } from "../column-width";
import { InlineAlert } from "@/components/shared/inline-alert";
import { ReportFilters } from "../../shared/report-filters";
import { reportError } from "../../shared/report-utils";
import type { ReportFilters as Filters } from "../../shared/types";
import { patchTables } from "../reconciliation";
import type { OriginalDocument, Reconciliation, ProcessedFile, ProcessedTable, Regime } from "../types";

/** Rows are consolidated subsidiado first, then contributivo, so the order is stable. */

type Store = { files: Partial<Record<Regime, ProcessedFile>>; digests: Partial<Record<Regime, string>>; originals: Partial<Record<Regime, OriginalDocument>> };
const EMPTY: Store = { files: {}, digests: {}, originals: {} };

function ResultsTable({ title, table, revision }: { title: string; table: ProcessedTable; revision: number }) {
  const [visible, setVisible] = useState(table.columns.map((column) => column.id));
  return <ConsumptionTable
    key={revision}
    title={title}
    rows={table.rows}
    singleLine
    columns={table.columns.map((column) => ({ ...column, header: column.label, className: columnWidthClass(column.label, table.rows.map((row) => row[column.id])), cell: (row: Record<string, unknown>) => (row[column.id] == null ? "" : String(row[column.id])) }))}
    visible={visible}
    onVisibleChange={setVisible}
    exportAction={null}
  />;
}

export default function SivigilaJsonPage() {
  const [store, setStore] = useState<Store>(EMPTY);
  const [controller, setController] = useState<AbortController | null>(null);
  const [tab, setTab] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  const query = useRef<AbortController | null>(null);
  const [report, setReport] = useState<Reconciliation | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [consulting, setConsulting] = useState(false);
  const [applied, setApplied] = useState<Filters | null>(null);
  const [filterRevision, setFilterRevision] = useState(0);
  useEffect(() => () => { query.current?.abort(); }, []);

  function clearResults() {
    query.current?.abort();
    setConsulting(false);
    setReport(null);
    setMessage(null);
    setApplied(null);
    setRevision(value => value + 1);
  }

  async function consult(filters: Filters) {
    clearResults();
    if (!loaded) { setMessage("Importa archivos JSON antes de consultar."); return; }
    const request = new AbortController();
    query.current = request;
    setApplied(filters);
    setConsulting(true);
    try {
      const archivos = ORDER.flatMap(regimen => {
        const file = store.files[regimen];
        const documento = store.originals[regimen];
        return file && documento ? [{ regimen, nombre: file.nombre, documento }] : [];
      });
      const result = await sivigilaJsonApi.conciliar(archivos, filters, request.signal);
      if (!request.signal.aborted) { setReport(result); setRevision(value => value + 1); }
    } catch (error) {
      if (!request.signal.aborted) setMessage(reportError(error as Error));
    } finally {
      if (!request.signal.aborted) setConsulting(false);
    }
  }

  const loaded = ORDER.some((regime) => store.files[regime]);
  const consolidated = useMemo(() => consolidate(report ? patchTables(store.files, report.detalle) : store.files), [store.files, report]);
  const visibleTabs = TABLES.filter(({ id }) => consolidated.tables[id].rows.length > 0);
  const analysisRows = useMemo(() => (report ? withTotal(summarizeBySite(report.detalle)) : null), [report]);
  const tabList = [...(analysisRows ? [{ id: "analisis", title: "Análisis" }] : []), ...visibleTabs];
  const activeTab = tabList.some(({ id }) => id === tab) ? tab : tabList[0]?.id;

  function onImported(regime: Regime, file: ProcessedFile, digest: string, original: OriginalDocument) {
    clearResults();
    setStore((current) => ({ files: { ...current.files, [regime]: file }, digests: { ...current.digests, [regime]: digest }, originals: { ...current.originals, [regime]: original } }));
    setRevision((value) => value + 1);
  }

  function duplicateOf(regime: Regime, digest: string): string | null {
    const other = regime === "subsidiado" ? "contributivo" : "subsidiado";
    return store.digests[other] === digest ? TITLE[other] : null;
  }

  async function exportUnified(signal: AbortSignal) {
    const sections = unifiedSections(consolidated.tables);
    if (sections.length === 0) throw new ExportError("No hay datos para exportar.");
    const blob = await sivigilaJsonApi.exportarUnido(sections.map(section => ({ ...section, formato: "xlsx" as const })), signal);
    if (!signal.aborted) downloadBlob(blob, "json-unificado.xlsx");
  }

  /** One ZIP with the JSON files of both regimes, split by codPrestador as before. */
  function downloadJson() {
    if (!report) return;
    downloadBlob(createZip(jsonDownloadEntries(store.files, store.originals, report.detalle)), "archivos-json.zip");
  }

  function clear() {
    clearResults();
    setFilterRevision(value => value + 1);
    setStore(EMPTY);
    setTab(null);
    setRevision((value) => value + 1);
  }

  return <div className="min-w-0 space-y-6">
    <PageHeader icon={<PulseIcon />} title="Validación JSON" description="Importa los archivos JSON de los regímenes Contributivo y Subsidiado para la notificación SIVIGILA." />
    <ReportFilters key={filterRevision} idPrefix="sivigila-json" api={sivigilaJsonApi} consulting={consulting} hasResults={Boolean(loaded || report || message)} consultDisabled={!loaded} requireDates onConsult={filters => void consult(filters)} onClear={clear}
      beforeConsult={<Button type="button" size="lg" className="min-w-36" disabled={!!controller} onClick={() => setController(new AbortController())}>Importar archivos</Button>} />
    {consulting && <InlineAlert>Conciliando archivos…</InlineAlert>}
    {message && <InlineAlert variant="error">{message}{applied && <Button type="button" onClick={() => void consult(applied)}>Reintentar</Button>}</InlineAlert>}
    {loaded && <ExportPanel canExport={loaded} canDownloadJson={Boolean(report)} onExportUnified={exportUnified} onDownloadJson={downloadJson} />}
    {!loaded && <EmptyCard title="Resultados" description="Selecciona un período y presiona Consultar." />}
    {loaded && visibleTabs.length === 0 && <Card><h3 className="text-base font-semibold text-gray-800 dark:text-white/90">No hay registros procesados.</h3></Card>}
    {tabList.length > 0 && <Tabs value={activeTab} onValueChange={(value) => setTab(String(value))} className="min-w-0">
      <TabsList aria-label="Tablas SIVIGILA">{tabList.map(({ id, title }) => <TabsTrigger key={id} value={id}>{title}</TabsTrigger>)}</TabsList>
      {analysisRows && <TabsPanel value="analisis" className="space-y-4"><AnalysisTable rows={analysisRows} revision={revision} /></TabsPanel>}
      {visibleTabs.map(({ id, title }) => <TabsPanel key={id} value={id} className="space-y-4"><ResultsTable key={revision} title={title} table={consolidated.tables[id]} revision={revision} /></TabsPanel>)}
    </Tabs>}
    {controller && <ImportDialog controller={controller} onClose={() => { controller.abort(); setController(null); }} onImported={onImported} duplicateOf={duplicateOf} />}
  </div>;
}
