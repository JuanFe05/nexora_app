import { DataTable, usePagedQuery, type DataTableColumn } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { PageMeta } from "@/components/shared/page-meta";
import { DocumentTextIcon } from "@/icons";
import { useMemo } from "react";
import { createBillingFetcher } from "../api/billing-api";
import type { BillingCatalog } from "../resources";
import { BillingSyncPage } from "./billing-sync-page";

const fieldLabels = {
  id: "ID",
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
} as const;

type BillingField = keyof typeof fieldLabels;
type BillingRow = { id: string | number } & Partial<Record<BillingField, string | number | null>>;
export default function BillingPage({ catalog }: { catalog?: BillingCatalog }) {
  return catalog ? <BillingCatalogPage catalog={catalog} /> : <BillingSyncPage />;
}

function BillingCatalogPage({ catalog }: { catalog: BillingCatalog }) {
  const resource = `catalogs/${catalog.slug}`;
  const { title, searchable } = catalog;
  const description = "Consulta los registros del catálogo de Facturación.";
  const fields: readonly BillingField[] = ["id", ...catalog.fields, "fecha_sincronizacion"];
  const columns: DataTableColumn<BillingRow>[] = fields.map((field) => ({
    id: field,
    header: fieldLabels[field],
    cell: (row) => row[field] ?? "—",
  }));
  const fetcher = useMemo(() => createBillingFetcher<BillingRow>(resource, searchable), [resource, searchable]);
  const query = usePagedQuery({ fetcher, initialPageSize: 25 });

  return (
    <div className="space-y-6">
      <PageMeta description={description} />
      <PageHeader title={title} description={description} icon={DocumentTextIcon} />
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
