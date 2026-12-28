import { useEffect, useState } from "react";
import { PageHeader } from "@/components/shared/page-header";
import { formatFileSize } from "@/components/shared/file-import";
import { ExportMenu } from "@/components/shared/data-table";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsPanel } from "@/components/ui/tabs";
import { PulseIcon } from "@/icons";
import { ApiError } from "@/lib/http/api-error";
import { downloadBlob } from "@/lib/table-export";
import { ConsumptionTable } from "../../lab-consumption/components/consumption-table";
import { reportError } from "../../shared/report-utils";
import { sivigilaJsonApi } from "../api/sivigila-json-api";
import { ImportDialog } from "../components/import-dialog";
import { REGIMES } from "../regimes";
import type { ImportStatus, ProcessedData, ProcessedTable, Regime, TableId } from "../types";

const TABLES: { id: TableId; title: string; indicator: string }[] = [
  { id: "transaccion", title: "Transacción", indicator: "Transacciones" },
  { id: "usuarios", title: "Usuarios", indicator: "Usuarios" },
  { id: "consultas", title: "Consultas", indicator: "Consultas" },
  { id: "procedimientos", title: "Procedimientos", indicator: "Procedimientos" },
];
type State = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; files: ImportStatus };
function ResultsTable({ regime, id, title, table, onExpired }: { regime: Regime; id: TableId; title: string; table: ProcessedTable; onExpired: () => void }) {
  const [visible, setVisible] = useState(table.columns.map((c) => c.id));
  return <ConsumptionTable title={title} rows={table.rows} columns={table.columns.map((c) => ({ ...c, header: c.label, cell: (row: Record<string, unknown>) => row[c.id] == null ? "" : String(row[c.id]) }))} visible={visible} onVisibleChange={setVisible} exportAction={<ExportMenu columns={table.columns} visibleIds={visible} disabled={!table.rows.length} exportFile={async (columns, format, signal) => {
    try {
      const blob = await sivigilaJsonApi.download(regime, id, columns, format, signal);
      if (!signal.aborted) downloadBlob(blob, `sivigila-${regime}-${id}.${format}`);
    } catch (error) {
      if (!signal.aborted && error instanceof ApiError && error.status === 404) onExpired();
      throw error;
    }
  }} />} />;
}
export default function SivigilaJsonPage() {
  const [state, setState] = useState<State>({ status: "loading" });
  const [revision, setRevision] = useState(0);
  const [regime, setRegime] = useState<Regime>("subsidiado");
  const [data, setData] = useState<{ regime: Regime; revision: number; tables: ProcessedData } | null>(null);
  const [dataError, setDataError] = useState<string | null>(null);
  const [controller, setController] = useState<AbortController | null>(null);
  const reload = () => setRevision((value) => value + 1);
  const file = state.status === "ready" ? state.files[regime] : null;
  const current = file && data?.regime === regime && data.revision === revision ? data.tables : null;
  useEffect(() => {
    const request = new AbortController();
    sivigilaJsonApi.fetchStatus(request.signal)
      .then((files) => { if (!request.signal.aborted) setState({ status: "ready", files }); })
      .catch((error: Error) => { if (!request.signal.aborted) setState({ status: "error", message: reportError(error) }); });
    return () => request.abort();
  }, [revision]);
  useEffect(() => {
    if (!file) return;
    const request = new AbortController();
    sivigilaJsonApi.fetchData(regime, request.signal).then((tables) => {
      if (!request.signal.aborted) { setData({ regime, revision, tables }); setDataError(null); }
    }).catch((error: Error) => {
      if (request.signal.aborted) return;
      if (error instanceof ApiError && error.status === 404) {
        setState((previous) => previous.status === "ready" ? { ...previous, files: { ...previous.files, [regime]: null } } : previous);
      } else setDataError(reportError(error));
    });
    return () => request.abort();
  }, [file, regime, revision]);
  useEffect(() => {
    if (state.status !== "ready") return;
    const expirations = Object.values(state.files).flatMap((entry) => entry ? [Date.parse(entry.expira_en)] : []);
    if (!expirations.length) return;
    const timer = setTimeout(() => { setData(null); reload(); }, Math.min(Math.max(Math.min(...expirations) - Date.now(), 0) + 1000, 2 ** 31 - 1));
    return () => clearTimeout(timer);
  }, [state]);
  useEffect(() => () => controller?.abort(), [controller]);
  return <div className="min-w-0 space-y-6">
    <PageHeader icon={<PulseIcon />} title="Notificación SIVIGILA JSON" description="Importa los archivos JSON de los regímenes Subsidiado y Contributivo para la notificación SIVIGILA." />
    <Card className="flex flex-wrap items-center justify-end gap-3"><Button type="button" size="lg" className="min-w-36" disabled={state.status !== "ready"} onClick={() => setController(new AbortController())}>Importar archivos</Button></Card>
    <Tabs value={regime} onValueChange={(value) => { setRegime(value as Regime); setDataError(null); }}><TabsList aria-label="Régimen">{REGIMES.map(({ id, title }) => <TabsTrigger key={id} value={id}>{title}</TabsTrigger>)}</TabsList></Tabs>
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{TABLES.map(({ id, indicator }) => <Card key={id}><p className="text-sm text-gray-500 dark:text-gray-400">{indicator}</p><p className="text-2xl font-semibold text-gray-800 dark:text-white/90">{current?.[id].rows.length ?? 0}</p></Card>)}</div>
    {state.status === "loading" && <p role="status">Consultando archivos importados…</p>}
    {(state.status === "error" || dataError) && <Card><p role="alert">{state.status === "error" ? state.message : dataError}</p><Button variant="outline" onClick={reload}>Reintentar</Button></Card>}
    {state.status === "ready" && !file && <Card><p>No se ha importado ningún archivo.</p></Card>}
    {file && <p className="break-all text-sm text-gray-500 dark:text-gray-400">{file.nombre} · {formatFileSize(file.tamano)} · Disponible hasta las {new Date(file.expira_en).toLocaleTimeString("es-CO")}.</p>}
    <Tabs key={regime} defaultValue="transaccion"><TabsList aria-label="Tablas SIVIGILA">{TABLES.map(({ id, title }) => <TabsTrigger key={id} value={id}>{title}</TabsTrigger>)}</TabsList>{TABLES.map(({ id, title }) => <TabsPanel key={id} value={id}>{current ? <ResultsTable key={`${regime}-${revision}-${file?.importado_en}`} regime={regime} id={id} title={title} table={current[id]} onExpired={() => { setData(null); setState((previous) => previous.status === "ready" ? { ...previous, files: { ...previous.files, [regime]: null } } : previous); }} /> : file && !dataError ? <p role="status">Procesando datos…</p> : null}</TabsPanel>)}</Tabs>
    {controller && <ImportDialog controller={controller} onClose={() => { controller.abort(); setController(null); }} onFailed={reload} onImported={(regime, file) => { setState((previous) => previous.status === "ready" ? { status: "ready", files: { ...previous.files, [regime]: file } } : previous); setData(null); }} />}
  </div>;
}
