import { DataTable, usePagedQuery, type DataTableColumn } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { PageMeta } from "@/components/shared/page-meta";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { useToast } from "@/components/shared/toast/use-toast";
import { ActionIconButton } from "@/components/shared/action-icon-button";
import { ManagementStatusBadge, SourceStatusBadge } from "../status-badges";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { PERMISSIONS } from "@/features/auth/permissions";
import { useAuth } from "@/features/auth/use-auth";
import { DocumentTextIcon } from "@/icons";
import { useMemo, useState } from "react";
import { createBillingFetcher, deleteOwnCatalogItem } from "../api/billing-api";
import { OwnCatalogDialog, type OwnCatalogRecord } from "../components/own-catalog-dialog";
import { errorMessage } from "../sync-format";
import { catalogColumnClass } from "../catalog-layout";
import { DateRangeFilter, type DateRange } from "../components/date-range-filter";
import { bogotaDay, formatDate, formatDateTime } from "../format-datetime";
import { hasDateRange, isEditable, type BillingCatalog } from "../resources";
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
  activo: "Estado",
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

function formatCell(field: BillingField, value: string | number | boolean | null | undefined) {
  if (field === "activo") return <StatusBadge estado={value === false ? "Inactivo" : "Activo"} />;
  if (value === null || value === undefined || value === "") return "—";
  if (field === "estado_origen") return <SourceStatusBadge value={String(value)} />;
  if (field === "estado_gestion") return <ManagementStatusBadge value={String(value)} />;
  if (dateTimeFields.has(field)) return formatDateTime(String(value));
  if (field === "fecha_nacimiento") return formatDate(String(value));
  if (moneyFields.has(field) && typeof value === "number") return value.toLocaleString("es-CO");
  return value;
}

type BillingField = keyof typeof fieldLabels;
type BillingRow = { id: string | number } & Partial<Record<BillingField, string | number | boolean | null>>;
const ownNouns: Record<string, { button: string; dialog: string }> = {
  "estados-gestion": { button: "Nuevo estado", dialog: "estado de gestión" },
  "motivos-devoluciones": { button: "Nuevo motivo", dialog: "motivo de devolución" },
  "estados-devoluciones": { button: "Nuevo estado", dialog: "estado de devolución" },
};

function toRecord(row: BillingRow): OwnCatalogRecord {
  return { id: String(row.id), codigo: row.codigo as string | null, nombre: row.nombre as string | null, descripcion: row.descripcion as string | null, activo: row.activo as boolean | null };
}

export default function BillingPage({ catalog }: { catalog?: BillingCatalog }) {
  return catalog ? <BillingCatalogPage catalog={catalog} /> : <BillingSyncPage />;
}

function BillingCatalogPage({ catalog }: { catalog: BillingCatalog }) {
  const resource = `catalogs/${catalog.slug}`;
  const { title, searchable } = catalog;
  const description = "Consulta los registros del catálogo de Facturación.";
  const editable = isEditable(catalog);
  const noun = ownNouns[catalog.slug] ?? { button: "Nuevo registro", dialog: "registro" };
  const { hasPermission } = useAuth();
  const canManage = editable && hasPermission(PERMISSIONS.facturacionCatalogosGestionar);
  const toast = useToast();
  const [editing, setEditing] = useState<{ record?: OwnCatalogRecord } | null>(null);
  const [removing, setRemoving] = useState<OwnCatalogRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const fields: readonly BillingField[] = editable ? catalog.fields : [...catalog.fields, "fecha_sincronizacion"];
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
        headerAction={canManage ? <Button type="button" onClick={() => setEditing({})}><Plus aria-hidden="true" />{noun.button}</Button> : undefined}
        rowActions={canManage ? (row) => (
          <>
            <ActionIconButton icon={Pencil} tooltip="Editar" label={`Editar ${row.nombre ?? ""}`}
              onClick={() => setEditing({ record: toRecord(row) })} />
            <ActionIconButton icon={Trash2} tone="danger" tooltip="Eliminar" label={`Eliminar ${row.nombre ?? ""}`}
              onClick={() => setRemoving(toRecord(row))} />
          </>
        ) : undefined}
      />
      {editing && (
        <OwnCatalogDialog slug={catalog.slug} noun={noun.dialog} record={editing.record} onClose={() => setEditing(null)}
          onSaved={() => { toast.success("El registro fue guardado."); query.reload(); }} />
      )}
      <ConfirmDialog open={removing !== null} onOpenChange={(open) => { if (!open && !deleting) setRemoving(null); }}
        title="Eliminar registro" variant="danger" confirmLabel="Eliminar" pending={deleting}
        description={`¿Eliminar «${removing?.nombre ?? ""}»? Si está en uso no se podrá eliminar; desactívelo en su lugar.`}
        onConfirm={async () => {
          if (!removing) return;
          setDeleting(true);
          try {
            await deleteOwnCatalogItem(catalog.slug, removing.id);
            toast.success("El registro fue eliminado.");
            query.reload();
          } catch (cause: unknown) {
            toast.error(errorMessage(cause, "No se pudo eliminar el registro."));
          } finally {
            setDeleting(false);
            setRemoving(null);
          }
        }} />
    </div>
  );
}
