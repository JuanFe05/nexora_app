import { DataTable, usePagedQuery, type DataTableColumn } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { PageMeta } from "@/components/shared/page-meta";
import { DocumentTextIcon } from "@/icons";
import { useMemo, useState } from "react";
import { createBillingFetcher } from "../api/billing-api";
import { catalogColumnClass } from "../catalog-layout";
import { DateRangeFilter, type DateRange } from "../components/date-range-filter";
import { bogotaDay, formatDate, formatDateTime } from "../format-datetime";
import { hasDateRange, type BillingCatalog } from "../resources";
import { BillingSyncPage } from "./billing-sync-page";

const fieldLabels = {
  id_origen: "ID de origen",
  nit_empresa: "NIT",
  nombre_empresa: "Nombre de empresa",
  tipo_empresa: "Tipo de empresa",
  fecha_sincronizacion: "Fecha de sincronización",
  tipo_documento: "Tipo de documento",
  numero_documento: "Número de documento",
  primer_nombre: "Primer nombre",
  segundo_nombre: "Segundo nombre",
  primer_apellido: "Primer apellido",
  segundo_apellido: "Segundo apellido",
  fecha_nacimiento: "Fecha de nacimiento",
  sexo: "Sexo",
  telefono: "Teléfono",
  codigo: "Código",
  descripcion: "Descripción",
  nombre: "Nombre",
  numero_admision: "Número de admisión",
  fecha_admision: "Fecha de admisión",
  numero_factura: "Número de factura",
  empresa: "Empresa",
  paciente: "Paciente",
  estado_origen: "Estado de origen",
  estado_gestion: "Estado de gestión",
  valor_total: "Valor total",
  numero_transaccion: "Número de transacción",
  fecha_transaccion: "Fecha de transacción",
  valor_liquidado_paciente: "Valor liquidado paciente",
  valor_cargo_entidad: "Valor cargo entidad",
} as const;

const dateTimeFields = new Set<BillingField>(["fecha_sincronizacion", "fecha_admision", "fecha_transaccion"]);
const moneyFields = new Set<BillingField>(["valor_total", "valor_liquidado_paciente", "valor_cargo_entidad"]);

function formatCell(field: BillingField, value: string | number | null | undefined) {
  if (value === null || value === undefined || value === "") return "—";
  if (dateTimeFields.has(field)) return formatDateTime(String(value));
  if (field === "fecha_nacimiento") return formatDate(String(value));
  if (moneyFields.has(field) && typeof value === "number") return value.toLocaleString("es-CO");
  return value;
}

type BillingField = keyof typeof fieldLabels;
type BillingRow = { id: string | number } & Partial<Record<BillingField, string | number | null>>;
export default function BillingPage({ catalog }: { catalog?: BillingCatalog }) {
  return catalog ? <BillingCatalogPage catalog={catalog} /> : <BillingSyncPage />;
}

function BillingCatalogPage({ catalog }: { catalog: BillingCatalog }) {
  const resource = `catalogs/${catalog.slug}`;
  const { title, searchable } = catalog;
  const description = "Consulta los registros del catálogo de Facturación.";
  const fields: readonly BillingField[] = [...catalog.fields, "fecha_sincronizacion"];
  const columns: DataTableColumn<BillingRow>[] = fields.map((field) => ({
    id: field,
    header: fieldLabels[field],
    cell: (row) => formatCell(field, row[field]),
    className: catalogColumnClass(field, moneyFields.has(field) ? "text-right tabular-nums" : undefined),
  }));
  const ranged = hasDateRange(catalog);
  // Default period: the last 7 Bogotá days; the user can change it and apply it explicitly.
  const [initialRange] = useState<DateRange>(() => ({ fecha_inicial: bogotaDay(-6), fecha_final: bogotaDay() }));
  const [range, setRange] = useState<DateRange>(initialRange);
  const fetcher = useMemo(
    () => createBillingFetcher<BillingRow>(resource, searchable, ranged ? range : {}),
    [resource, searchable, ranged, range],
  );
  const query = usePagedQuery({ fetcher, initialPageSize: 10 });

  return (
    <div className="space-y-6">
      <PageMeta description={description} />
      <PageHeader title={title} description={description} icon={DocumentTextIcon} />
      {ranged && (
        <DateRangeFilter initial={initialRange} disabled={query.loading}
          onApply={(next) => { setRange(next); query.setPage(1); }} />
      )}
      <DataTable
        compact
        stableQueryLayout
        title={title}
        columns={columns}
        rows={query.items}
        getRowId={(row) => row.id}
        loading={query.loading}
        error={query.error ? { message: query.error.message, onRetry: query.reload } : null}
        total={query.total}
        page={query.page}
        pageSize={query.pageSize}
        onPageChange={query.setPage}
        onPageSizeChange={query.setPageSize}
        showSearch={searchable}
        search={query.search}
        onSearchChange={query.setSearch}
      />
    </div>
  );
}
