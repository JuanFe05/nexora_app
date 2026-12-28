import { useMemo, useState } from "react";
import { ClearButton } from "@/components/shared/query-actions";
import { PageHeader } from "@/components/shared/page-header";
import { ExportMenu } from "@/components/shared/data-table";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsPanel, TabsTrigger } from "@/components/ui/tabs";
import { BoxIcon } from "@/icons/box";
import { PulseIcon } from "@/icons";
import { downloadBlob } from "@/lib/table-export";
import { ConsumptionTable } from "../../lab-consumption/components/consumption-table";
import { sivigilaJsonApi, type ExportBody } from "../api/sivigila-json-api";
import { ImportDialog } from "../components/import-dialog";
import { REGIMES, TITLE } from "../regimes";
import { consolidate, ORDER, TABLES } from "../consolidate";
import { columnWidthClass } from "../column-width";
import type { ProcessedFile, ProcessedTable, Regime, TableId } from "../types";

/** Rows are consolidated subsidiado first, then contributivo, so the order is stable. */
const number = new Intl.NumberFormat("es-CO");

type Store = { files: Partial<Record<Regime, ProcessedFile>>; digests: Partial<Record<Regime, string>> };
const EMPTY: Store = { files: {}, digests: {} };

function ResultsTable({ id, title, table, revision }: { id: TableId; title: string; table: ProcessedTable; revision: number }) {
  const [visible, setVisible] = useState(table.columns.map((column) => column.id));
  return <ConsumptionTable
    key={revision}
    title={title}
    rows={table.rows}
    singleLine
    columns={table.columns.map((column) => ({ ...column, header: column.label, className: columnWidthClass(column.label, table.rows.map((row) => row[column.id])), cell: (row: Record<string, unknown>) => (row[column.id] == null ? "" : String(row[column.id])) }))}
    visible={visible}
    onVisibleChange={setVisible}
    exportAction={<ExportMenu columns={table.columns} visibleIds={visible} disabled={!table.rows.length} exportFile={async (columns, format, signal) => {
      if (format !== "csv" && format !== "xlsx") throw new Error("Formato no disponible para esta tabla.");
      const body: ExportBody = {
        tabla: id,
        formato: format,
        columnas: columns.map((column) => ({ id: column.id, type: "text" as const })),
        filas: table.rows as ExportBody["filas"],
      };
      const blob = await sivigilaJsonApi.exportar(body, signal);
      if (!signal.aborted) downloadBlob(blob, `sivigila-${id}.${format}`);
    }} />}
  />;
}

export default function SivigilaJsonPage() {
  const [store, setStore] = useState<Store>(EMPTY);
  const [controller, setController] = useState<AbortController | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [tab, setTab] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  const loaded = ORDER.some((regime) => store.files[regime]);
  const consolidated = useMemo(() => consolidate(store.files), [store.files]);
  const visibleTabs = TABLES.filter(({ id }) => consolidated.tables[id].rows.length > 0);
  const activeTab = visibleTabs.some(({ id }) => id === tab) ? tab : visibleTabs[0]?.id;

  function onImported(regime: Regime, file: ProcessedFile, digest: string) {
    setStore((current) => ({ files: { ...current.files, [regime]: file }, digests: { ...current.digests, [regime]: digest } }));
    setRevision((value) => value + 1);
  }

  function duplicateOf(regime: Regime, digest: string): string | null {
    const other = regime === "subsidiado" ? "contributivo" : "subsidiado";
    return store.digests[other] === digest ? TITLE[other] : null;
  }

  function clear() {
    setStore(EMPTY);
    setConfirmClear(false);
    setTab(null);
    setRevision((value) => value + 1);
  }

  return <div className="min-w-0 space-y-6">
    <PageHeader icon={<PulseIcon />} title="Notificación SIVIGILA JSON" description="Importa los archivos JSON de los regímenes Contributivo y Subsidiado para la notificación SIVIGILA." />
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">Archivos de importación</h2>
        <div className="flex flex-wrap justify-end gap-3">
          <ClearButton disabled={!loaded || !!controller} onClear={() => setConfirmClear(true)} />
          <Button type="button" size="lg" className="min-w-36" disabled={!!controller} onClick={() => setController(new AbortController())}>Importar archivos</Button>
        </div>
      </div>
    </Card>
    {loaded && <div className="grid grid-cols-2 gap-4 lg:grid-cols-6" aria-label="Indicadores">
      {[...TABLES.map(({ id, indicator }) => ({ label: indicator, count: consolidated.totales[id] })), ...REGIMES.map(({ id, title }) => ({ label: title, count: consolidated.regimenes[id] }))].map(({ label, count }) => (
        <Card key={label} className="min-w-0"><p className="truncate text-sm text-gray-500 dark:text-gray-400">{label}</p><p className="text-2xl font-semibold text-gray-800 dark:text-white/90">{number.format(count)}</p></Card>
      ))}
    </div>}
    {!loaded && <Card><div className="flex flex-col items-center justify-center py-12 text-center text-gray-500 dark:text-gray-400"><div className="mb-3 flex size-12 items-center justify-center rounded-full bg-gray-100 dark:bg-gray-800"><BoxIcon aria-hidden="true" className="size-6 text-gray-800 dark:text-white/90" /></div><h3 className="text-base font-semibold text-gray-800 dark:text-white/90">No se ha importado ningún archivo.</h3><p className="mt-1 text-sm text-gray-500 dark:text-gray-400">Importa archivos JSON para ver los resultados.</p></div></Card>}
    {loaded && visibleTabs.length === 0 && <Card><h3 className="text-base font-semibold text-gray-800 dark:text-white/90">No hay registros procesados.</h3></Card>}
    {visibleTabs.length > 0 && <Tabs value={activeTab} onValueChange={(value) => setTab(String(value))} className="min-w-0">
      <TabsList aria-label="Tablas SIVIGILA">{visibleTabs.map(({ id, title }) => <TabsTrigger key={id} value={id}>{title}</TabsTrigger>)}</TabsList>
      {visibleTabs.map(({ id, title }) => <TabsPanel key={id} value={id} className="space-y-4"><ResultsTable id={id} title={title} table={consolidated.tables[id]} revision={revision} /></TabsPanel>)}
    </Tabs>}
    {controller && <ImportDialog controller={controller} onClose={() => { controller.abort(); setController(null); }} onImported={onImported} duplicateOf={duplicateOf} />}
    <Dialog open={confirmClear} onOpenChange={(open) => setConfirmClear(open)}>
      <DialogContent showCloseButton={false}>
        <DialogTitle>Limpiar</DialogTitle>
        <DialogDescription>Se eliminarán los archivos y todos los resultados procesados de ambos regímenes de esta pantalla. Esta acción no se puede deshacer.</DialogDescription>
        <DialogFooter>
          <Button variant="outline" onClick={() => setConfirmClear(false)}>Cancelar</Button>
          <Button variant="destructive" onClick={clear}>Limpiar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}
