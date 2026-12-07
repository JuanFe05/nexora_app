import { DataTable, usePagedQuery, type DataTableColumn } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { PageMeta } from "@/components/shared/page-meta";
import { DocumentTextIcon, PulseIcon } from "@/icons";
import { useMemo } from "react";
import { createBillingFetcher } from "../api/billing-api";
import { billingSync, type BillingCatalog } from "../resources";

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
  consulta: "Consulta",
  estado: "Estado",
  fecha_inicio_ventana: "Inicio de ventana",
  fecha_fin_ventana: "Fin de ventana",
  iniciada_en: "Inicio de ejecución",
  finalizada_en: "Fin de ejecución",
  leidos: "Leídos",
  insertados: "Insertados",
  actualizados: "Actualizados",
  sin_cambios: "Sin cambios",
  con_error: "Con error",
  mensaje_error: "Mensaje de error",
} as const;

type BillingField = keyof typeof fieldLabels;
type BillingRow = { id: string | number } & Partial<Record<BillingField, string | number | null>>;
const syncFields = [
  "id", "consulta", "estado", "fecha_inicio_ventana", "fecha_fin_ventana",
  "iniciada_en", "finalizada_en", "leidos", "insertados", "actualizados",
  "sin_cambios", "con_error", "mensaje_error",
] as const satisfies readonly BillingField[];

export default function BillingPage({ catalog }: { catalog?: BillingCatalog }) {
  const resource = catalog ? `catalogs/${catalog.slug}` : "sync/runs";
  const title = catalog?.title ?? billingSync.title;
  const searchable = catalog?.searchable ?? false;
  const description = catalog
    ? "Consulta los registros del catálogo de Facturación."
    : "Consulta el historial de ejecuciones de sincronización.";
  const fields: readonly BillingField[] = catalog ? ["id", ...catalog.fields, "fecha_sincronizacion"] : syncFields;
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
      <PageHeader title={title} description={description} icon={catalog ? DocumentTextIcon : PulseIcon} />
      {!catalog && (
        <p className="rounded-lg bg-gray-100 p-4 text-sm text-gray-700 dark:bg-white/5 dark:text-gray-300">
          La sincronización aún no está habilitada desde esta pantalla.
        </p>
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
