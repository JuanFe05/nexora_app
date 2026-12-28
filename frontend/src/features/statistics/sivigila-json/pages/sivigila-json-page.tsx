import { useEffect, useRef, useState } from "react";
import { ClearButton } from "@/components/shared/query-actions";
import { BoxIcon } from "@/icons/box";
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
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import type { ImportStatus, ProcessedData, ProcessedTable, TableId } from "../types";

const TABLES: { id: TableId; title: string; indicator: string }[] = [
  { id: "transaccion", title: "Transacción", indicator: "Transacciones" },
  { id: "usuarios", title: "Usuarios", indicator: "Usuarios" },
  { id: "consultas", title: "Consultas", indicator: "Consultas" },
  { id: "procedimientos", title: "Procedimientos", indicator: "Procedimientos" },
];
type State = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; files: ImportStatus };
function ResultsTable({ id, title, table, onExpired }: { id: TableId; title: string; table: ProcessedTable; onExpired: () => void }) {
  const [visible, setVisible] = useState(table.columns.map((c) => c.id));
  return <ConsumptionTable title={title} rows={table.rows} columns={table.columns.map((c) => ({ ...c, header: c.label, cell: (row: Record<string, unknown>) => row[c.id] == null ? "" : String(row[c.id]) }))} visible={visible} onVisibleChange={setVisible} exportAction={<ExportMenu columns={table.columns} visibleIds={visible} disabled={!table.rows.length} exportFile={async (columns, format, signal) => {
    try {
      const blob = await sivigilaJsonApi.download(id, columns, format, signal);
      if (!signal.aborted) downloadBlob(blob, `sivigila-${id}.${format}`);
    } catch (error) {
      if (!signal.aborted && error instanceof ApiError && error.status === 404) onExpired();
      throw error;
    }
  }} />} />;
}
export default function SivigilaJsonPage() {
  const [state, setState] = useState<State>({ status: "loading" });
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState<ProcessedData | null>(null);
  const [dataError, setDataError] = useState<string | null>(null);
  const [controller, setController] = useState<AbortController | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [clearError, setClearError] = useState<string | null>(null);
  const epoch = useRef(0);
  const activeRequest = useRef<AbortController | null>(null);
  const clearRequest = useRef<AbortController | null>(null);
  const reload = () => {
    epoch.current += 1;
    activeRequest.current?.abort();
    setData(null);
    setDataError(null);
    setRevision((value) => value + 1);
  };
  const current = data;
  const [tab, setTab] = useState<string | null>(null);
  const visibleTabs = TABLES.filter(({ id }) => current && current[id].rows.length > 0);
  const activeTab = visibleTabs.some(({ id }) => id === tab) ? tab : visibleTabs[0]?.id;
  const files = state.status === "ready" ? Object.values(state.files).filter((entry) => entry !== null) : [];
  useEffect(() => {
    if (clearRequest.current) return;
    const request = new AbortController();
    activeRequest.current = request;
    const generation = epoch.current;
    const valid = () => !request.signal.aborted && epoch.current === generation;
    async function fetch() {
      try {
        const status = await sivigilaJsonApi.fetchStatus(request.signal);
        if (!valid()) return;
        setState({ status: "ready", files: status });
        if (!Object.values(status).some(Boolean)) return;
        try {
          const tables = await sivigilaJsonApi.fetchData(request.signal);
          if (valid()) { setData(tables); setState({ status: "ready", files: tables.archivos }); }
        } catch (error) {
          if (!valid()) return;
          if (error instanceof ApiError && error.status === 404) {
            setData(null);
            setState({ status: "ready", files: { subsidiado: null, contributivo: null } });
          } else setDataError(reportError(error instanceof Error ? error : new Error(String(error))));
        }
      } catch (error) {
        if (valid()) setState({ status: "error", message: reportError(error instanceof Error ? error : new Error(String(error))) });
      }
    }
    void fetch();
    return () => request.abort();
  }, [revision]);
  async function clear() {
    if (clearing || controller || clearRequest.current) return;
    const request = new AbortController();
    clearRequest.current = request;
    epoch.current += 1;
    activeRequest.current?.abort();
    setClearing(true);
    setClearError(null);
    try {
      await sivigilaJsonApi.clear(request.signal);
      if (request.signal.aborted) return;
      setState({ status: "ready", files: { subsidiado: null, contributivo: null } });
      setConfirmClear(false);
      reload();
    } catch (error) {
      if (!request.signal.aborted) setClearError(error instanceof ApiError ? error.message : "No se pudo limpiar. Intenta de nuevo.");
    } finally {
      if (!request.signal.aborted) setClearing(false);
      clearRequest.current = null;
    }
  }
  useEffect(() => () => clearRequest.current?.abort(), []);
  useEffect(() => {
    if (state.status !== "ready" || clearing) return;
    const expirations = Object.values(state.files).flatMap((entry) => entry ? [Date.parse(entry.expira_en)] : []);
    if (!expirations.length) return;
    const timer = setTimeout(() => { setData(null); reload(); }, Math.min(Math.max(Math.min(...expirations) - Date.now(), 0) + 1000, 2 ** 31 - 1));
    return () => clearTimeout(timer);
  }, [state, clearing]);
  useEffect(() => () => controller?.abort(), [controller]);
  return <div className="min-w-0 space-y-6">
    <PageHeader icon={<PulseIcon />} title="Notificación SIVIGILA JSON" description="Importa los archivos JSON de los regímenes Subsidiado y Contributivo para la notificación SIVIGILA." />
    <Card><h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">Archivos de importación</h2><div className="flex flex-wrap justify-end gap-3"><ClearButton disabled={state.status !== "ready" || clearing || !!controller} onClear={() => { setClearError(null); setConfirmClear(true); }} /><Button type="button" size="lg" className="min-w-36" disabled={state.status !== "ready" || clearing || !!controller} onClick={() => setController(new AbortController())}>Importar archivos</Button></div></Card>
    {files.length > 0 && current && <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[...TABLES.map(({ id, indicator }) => ({ label: indicator, count: current.totales[id] })), { label: "Régimen Subsidiado", count: current.regimenes.subsidiado }, { label: "Régimen Contributivo", count: current.regimenes.contributivo }].map(({ label, count }) => <Card key={label}><p className="text-sm text-gray-500 dark:text-gray-400">{label}</p><p className="text-2xl font-semibold text-gray-800 dark:text-white/90">{count}</p></Card>)}</div>}
    {state.status === "loading" && <p role="status">Consultando archivos importados…</p>}
    {(state.status === "error" || dataError) && <Card><p role="alert">{state.status === "error" ? state.message : dataError}</p><Button variant="outline" onClick={reload}>Reintentar</Button></Card>}
    {state.status === "ready" && !dataError && (!files.length || (current && !visibleTabs.length)) && <Card><div className="flex flex-col items-center justify-center py-12 text-center text-gray-500 dark:text-gray-400"><div className="mb-3 flex size-12 items-center justify-center rounded-full bg-gray-100 dark:bg-gray-800"><BoxIcon aria-hidden="true" className="size-6 text-gray-800 dark:text-white/90" /></div><h3 className="text-base font-semibold text-gray-800 dark:text-white/90">{files.length ? "No hay registros procesados." : "No se ha importado ningún archivo."}</h3><p className="mt-1 text-sm text-gray-500 dark:text-gray-400">Importa archivos JSON para ver los resultados.</p></div></Card>}
    {files.map((file) => <p key={file.nombre} className="break-all text-sm text-gray-500 dark:text-gray-400">{file.nombre} · {formatFileSize(file.tamano)} · Disponible hasta las {new Date(file.expira_en).toLocaleTimeString("es-CO")}.</p>)}
    {files.length > 0 && !current && !dataError && <p role="status">Procesando datos…</p>}
    {current && visibleTabs.length > 0 && <Tabs value={activeTab} onValueChange={(value) => setTab(String(value))} className="min-w-0"><TabsList aria-label="Tablas SIVIGILA">{visibleTabs.map(({ id, title }) => <TabsTrigger key={id} value={id}>{title}</TabsTrigger>)}</TabsList>{visibleTabs.map(({ id, title }) => <TabsPanel key={id} value={id} className="space-y-4"><ResultsTable key={`${revision}-${id}`} id={id} title={title} table={current[id]} onExpired={reload} /></TabsPanel>)}</Tabs>}
    {controller && <ImportDialog controller={controller} onClose={() => { controller.abort(); setController(null); }} onFailed={reload} onImported={reload} />}
    <Dialog open={confirmClear} onOpenChange={(open) => { if (!clearing) setConfirmClear(open); }}><DialogContent showCloseButton={!clearing}><DialogTitle>Limpiar</DialogTitle><DialogDescription>Se eliminarán los archivos importados y todos los resultados procesados de ambos regímenes. Esta acción no se puede deshacer.</DialogDescription>{clearError && <p role="alert">{clearError}</p>}<DialogFooter><Button variant="outline" disabled={clearing} onClick={() => setConfirmClear(false)}>Cancelar</Button><Button variant="destructive" disabled={clearing} onClick={() => void clear()}>Limpiar</Button></DialogFooter></DialogContent></Dialog>
  </div>;
}
