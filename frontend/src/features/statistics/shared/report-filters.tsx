import { useState, type ReactNode } from "react";
import { DateField } from "@/components/shared/date-field";
import { MultiSelect, type MultiSelectValue } from "@/components/shared/multi-select";
import { ClearButton, ConsultButton } from "@/components/shared/query-actions";
import { Card } from "@/components/ui/card";
import { restrictedIds } from "./report-utils";
import type { ReportFilters as Filters } from "./types";
import { useCatalog } from "./use-catalog";
import type { createReportApi } from "./report-api";

export type CatalogApi = Pick<ReturnType<typeof createReportApi>, "fetchSites" | "fetchCompanies"> & Partial<Pick<ReturnType<typeof createReportApi>, "fetchProductLines">>;
/** One short, uniform message for every filter catalog; the retry icon sits beside it. */
const CATALOG_ERROR = "Error al cargar opciones";

export function ReportFilters({ idPrefix, api, productLineFilter = true, consulting, hasResults, beforeConsult, consultDisabled = false, requireDates = false, onConsult, onClear }: {
  idPrefix: string;
  api: CatalogApi;
  productLineFilter?: boolean;
  consulting: boolean;
  hasResults: boolean;
  beforeConsult?: ReactNode;
  /** Blocks Consultar while the page lacks a precondition (for example, imported files). */
  consultDisabled?: boolean;
  /** Disables Consultar until both dates are chosen; the errors still appear when submitting. */
  requireDates?: boolean;
  onConsult: (filters: Filters) => void;
  onClear: () => void;
}) {
  const sites = useCatalog(api.fetchSites, CATALOG_ERROR);
  const companies = useCatalog(api.fetchCompanies, CATALOG_ERROR);
  const productLines = useCatalog(productLineFilter ? api.fetchProductLines : undefined, CATALOG_ERROR);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [selectedSites, setSelectedSites] = useState<MultiSelectValue[]>([]);
  const [selectedCompanies, setSelectedCompanies] = useState<MultiSelectValue[]>([]);
  const [selectedProductLines, setSelectedProductLines] = useState<MultiSelectValue[]>([]);
  const [errors, setErrors] = useState<{ startDate?: string; endDate?: string }>({});
  const catalogsUnavailable = sites.loading || companies.loading || Boolean(sites.error || companies.error) || (productLineFilter && (productLines.loading || Boolean(productLines.error)));
  const nothingToClear = !startDate && !endDate && !selectedSites.length && !selectedCompanies.length && !selectedProductLines.length && !errors.startDate && !errors.endDate && !hasResults;

  function consult() {
    const nextErrors = {
      startDate: !startDate
        ? "La fecha inicial es obligatoria."
        : endDate && startDate > endDate
          ? "La fecha inicial no puede ser posterior a la fecha final."
          : undefined,
      endDate: !endDate ? "La fecha final es obligatoria." : undefined,
    };
    setErrors(nextErrors);
    if (nextErrors.startDate || nextErrors.endDate || catalogsUnavailable || consulting || consultDisabled) return;
    onConsult({ startDate, endDate, sites: restrictedIds(selectedSites, sites.items), companies: restrictedIds(selectedCompanies, companies.items), productLines: productLineFilter ? restrictedIds(selectedProductLines, productLines.items) : [] });
  }
  function clear() {
    setStartDate("");
    setEndDate("");
    setSelectedSites([]);
    setSelectedCompanies([]);
    setSelectedProductLines([]);
    setErrors({});
    onClear();
  }
  return (
    <Card>
      <h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">Filtros de consulta</h2>
      <form noValidate onSubmit={(event) => { event.preventDefault(); consult(); }} className="space-y-5">
        <div className={`grid min-w-0 grid-cols-1 gap-5 sm:grid-cols-2 ${productLineFilter ? "lg:grid-cols-3 2xl:grid-cols-5" : "lg:grid-cols-4"}`}>
          <DateField id={`${idPrefix}-start-date`} label="Fecha inicial" value={startDate} onChange={setStartDate} required maxDate="today" error={errors.startDate} />
          <DateField id={`${idPrefix}-end-date`} label="Fecha final" value={endDate} onChange={setEndDate} required maxDate="today" error={errors.endDate} />
          <MultiSelect id={`${idPrefix}-sites`} label="Sede" placeholder="Seleccionar sedes" options={sites.items.map((item) => ({ value: item.id, label: item.nombre }))} value={selectedSites} onChange={setSelectedSites} loading={sites.loading} error={sites.error} onRetry={sites.retry} />
          <MultiSelect id={`${idPrefix}-companies`} label="Empresa" placeholder="Seleccionar empresas" searchable options={companies.items.map((item) => ({ value: item.id, label: item.nombre }))} value={selectedCompanies} onChange={setSelectedCompanies} loading={companies.loading} error={companies.error} onRetry={companies.retry} />
          {productLineFilter && <MultiSelect id={`${idPrefix}-product-lines`} label="Línea de Producto" placeholder="Seleccionar líneas de producto" searchable options={productLines.items.map((item) => ({ value: item.id, label: item.nombre }))} value={selectedProductLines} onChange={setSelectedProductLines} loading={productLines.loading} error={productLines.error} onRetry={productLines.retry} />}
        </div>
        <div className="flex flex-wrap justify-end gap-3">
          <ClearButton onClear={clear} disabled={nothingToClear} />
          {beforeConsult}
          <ConsultButton className="min-w-36" disabled={catalogsUnavailable || consultDisabled || (requireDates && (!startDate || !endDate))} busy={consulting} busyLabel="Consultando…" />
        </div>
      </form>
    </Card>
  );
}
