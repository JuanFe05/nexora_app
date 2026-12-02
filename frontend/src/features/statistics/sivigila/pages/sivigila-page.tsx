import { useCallback, useEffect, useState } from "react";
import { PageHeader } from "@/components/shared/page-header";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsPanel, TabsTrigger } from "@/components/ui/tabs";
import { PulseIcon } from "@/icons";
import { ReportFilters } from "../../shared/report-filters";
import { reportError } from "../../shared/report-utils";
import type { ReportFilters as Filters } from "../../shared/types";
import { sivigilaApi } from "../api/sivigila-api";
import { AnalysisTab } from "../components/analysis-tab";
import { EventTable } from "../components/event-table";
import type { SivigilaEvent, SivigilaReport } from "../types";

const TABS: readonly { value: "analisis" | SivigilaEvent; label: string }[] = [
  { value: "analisis", label: "Análisis" },
  { value: "general", label: "General" },
  { value: "ira", label: "Evento IRA" },
  { value: "eda", label: "Evento EDA" },
  { value: "dengue", label: "Dengue" },
  { value: "varicela", label: "Varicela" },
  { value: "rabia", label: "Exposición Rábica" },
];

type State = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; report: SivigilaReport };

/** Se monta al consultar: una solicitud alimenta todas las pestañas, así que cambiar de pestaña no vuelve a consultar. */
function SivigilaResults({ filters, onLoadingChange }: { filters: Filters; onLoadingChange: (loading: boolean) => void }) {
  const [state, setState] = useState<State>({ status: "loading" });
  const [tab, setTab] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const retry = useCallback(() => { setState({ status: "loading" }); setRevision((value) => value + 1); }, []);
  useEffect(() => {
    const controller = new AbortController();
    sivigilaApi.fetchReport(filters, controller.signal)
      .then((report) => setState({ status: "ready", report }))
      .catch((error: Error) => { if (!controller.signal.aborted) setState({ status: "error", message: reportError(error) }); });
    return () => controller.abort();
  }, [filters, revision]);
  const loading = state.status === "loading";
  useEffect(() => {
    onLoadingChange(loading);
    return () => onLoadingChange(false);
  }, [loading, onLoadingChange]);

  const report = state.status === "ready" ? state.report : null;
  const queryError = state.status === "error" ? { message: state.message, onRetry: retry } : null;
  const visibleTabs = TABS.filter(({ value }) => report || value !== "analisis");
  const emptyReport = report?.total_registros === 0;
  const defaultTab = report && !emptyReport ? "analisis" : "general";
  const activeTab = tab && (tab !== "analisis" || report) ? tab : defaultTab;
  return (
    <Tabs value={activeTab} onValueChange={(value) => setTab(String(value))} className="min-w-0">
      <TabsList aria-label="Pestañas de Notificación SIVIGILA">
        {visibleTabs.map(({ value, label }) => (
          <TabsTrigger key={value} value={value}>
            {label}
            {value !== "analisis" && <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600 dark:bg-white/10 dark:text-gray-300">{report?.pestanas[value].length ?? 0}</span>}
          </TabsTrigger>
        ))}
      </TabsList>
      {visibleTabs.map(({ value }) => (
        <TabsPanel key={value} value={value} className="space-y-4">
          {value === "analisis" ? report && <>
            {emptyReport && <EventTable event="general" report={report} loading={false} error={null} allowEmptyExport />}
            <AnalysisTab report={report} showHeader={!emptyReport} />
          </> : <EventTable event={value} report={report} loading={loading} error={queryError} />}
        </TabsPanel>
      ))}
    </Tabs>
  );
}

export default function SivigilaPage() {
  const [applied, setApplied] = useState<{ filters: Filters; revision: number } | null>(null);
  const [consulting, setConsulting] = useState(false);
  return (
    <div className="min-w-0 space-y-6">
      <PageHeader icon={<PulseIcon />} title="Notificación SIVIGILA" description="Procesa las atenciones del período y clasifica los eventos IRA, EDA, Dengue, Varicela y Exposición Rábica." />
      <ReportFilters idPrefix="sivigila" api={sivigilaApi} consulting={consulting} hasResults={Boolean(applied)} onConsult={(filters) => setApplied((current) => ({ filters, revision: (current?.revision ?? 0) + 1 }))} onClear={() => setApplied(null)} />
      {applied ? <SivigilaResults key={applied.revision} filters={applied.filters} onLoadingChange={setConsulting} /> : (
        <Card>
          <h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">Resultados</h2>
          <p className="text-sm text-gray-500 dark:text-gray-400">Selecciona un período y presiona Consultar.</p>
        </Card>
      )}
    </div>
  );
}
