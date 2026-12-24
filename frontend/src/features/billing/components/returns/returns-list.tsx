import { useCanSeeCreator } from "../../use-can-see-creator";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Eye, FilePenLine, Pencil } from "lucide-react";
import { ActionIconButton } from "@/components/shared/action-icon-button";
import { useNavigate } from "react-router";
import { billingSupports } from "../../resources";
import { Card } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DataTable, type DataTableColumn } from "@/components/shared/data-table";
import { ConsultButton, ClearButton } from "@/components/shared/query-actions";
import { DateField } from "@/components/shared/date-field";
import { getReturn, listReturns } from "../../api/returns-api";
import { formatDateTime } from "../../format-datetime";
import { RETURN_STATUS_LABELS, type ReturnDetail, type ReturnRow, type ReturnStatus, type ReturnView } from "../../return-types";
import { RECORD_KINDS, type RecordKind } from "../../support-types";
import { useReturnsListState, useReturnsPagedQuery } from "./use-returns-list-state";
import { ReturnReviewBadge, ReturnStatusBadge } from "./return-status-badge";

const ALL = "__all__";

export type ReturnsListProps = {
  title: string;
  view: ReturnView;
  /** Auxiliar sees invoice, EPS and assignee; the advisor sees the compact table. */
  detailed: boolean;
  statuses: readonly ReturnStatus[];
  actionLabel: string;
  onOpen: (id: string) => void;
  readOnly?: boolean;
  onReview?: (id: string) => void;
  onEdit?: (id: string) => void;
  /** Changing this value reloads the table (after a mutation). */
  refreshKey?: number;
  actions?: ReactNode;
  advisors?: { id: string; nombre: string }[];
};

/** Filterable, server-paginated table of returns, shared by both profiles. */
export function ReturnsList({ view, detailed, statuses, actionLabel, onOpen, onEdit, refreshKey = 0, actions, advisors, readOnly = false, onReview }: ReturnsListProps) {
  const canSeeCreator = useCanSeeCreator();
  const navigate = useNavigate();
  const { initial, applied, setApplied } = useReturnsListState(view);
  const [kind, setKind] = useState<RecordKind | "">(initial.applied.tipo ?? "");
  const [number, setNumber] = useState(initial.applied.numero ?? "");
  const [status, setStatus] = useState(initial.applied.estado ?? "");
  const [from, setFrom] = useState(initial.applied.desde ?? "");
  const [to, setTo] = useState(initial.applied.hasta ?? "");
  const [advisor, setAdvisor] = useState(initial.applied.asesor ?? "");
  const fetcher = useCallback(async ({ limit, offset, signal }: { limit: number; offset: number; signal: AbortSignal }) => {
    const page = await listReturns({ ...applied, limit, offset }, signal);
    if (view !== "gestionadas") return page;
    const items = await Promise.all(page.items.map(row => getReturn(row.id, signal)));
    return { ...page, items };
  }, [applied, view]);
  const query = useReturnsPagedQuery(view, applied, initial, fetcher);
  // Explicit reload on every external refresh. A dependency that the callback body never reads
  // is dropped by the production React Compiler, so it cannot be the refresh trigger.
  const reload = query.reload;
  const lastRefresh = useRef(refreshKey);
  useEffect(() => {
    if (lastRefresh.current === refreshKey) return;
    lastRefresh.current = refreshKey;
    reload();
  }, [refreshKey, reload]);
  const filtered = Object.entries(applied).some(([key, value]) => key !== "vista" && Boolean(value));

  function apply(event: React.FormEvent) {
    event.preventDefault();
    query.setPage(1);
    setApplied({ vista: view, tipo: kind, numero: number.trim(), estado: status, desde: from, hasta: to, asesor: advisors ? advisor : "" });
  }
  function clear() {
    setKind(""); setNumber(""); setStatus(""); setFrom(""); setTo(""); setAdvisor(""); query.setPage(1);
    if (view === "mias" || view === "gestionadas") query.setPageSize(10);
    setApplied({ vista: view });
  }

  const statusItems = [{ value: ALL, label: "Todos" }, ...statuses.map((value) => ({ value, label: RETURN_STATUS_LABELS[value] }))];
  const kindItems = [{ value: ALL, label: "Todos" }, ...RECORD_KINDS];

  const columns: DataTableColumn<ReturnRow>[] = [
    { id: "status", header: "Estado de devolución", cell: row => <div className="flex flex-col items-start gap-1"><ReturnStatusBadge status={row.estado} />{detailed && row.estado === "REENVIADA" && <span className="text-xs text-brand-600">Pendiente de revisión</span>}</div> },
    ...(detailed ? [{ id: "reviewStatus", header: "Estado de revisión", className: "whitespace-nowrap", cell: (row: ReturnRow) => <ReturnReviewBadge status={row.estado_revision} /> }] : []),
    { id: "kind", header: "Tipo de registro", cell: row => row.tipo_registro === "ADMISION" ? "Admisión" : "Transacción" },
    { id: "number", header: detailed ? "Número" : "Número de admisión o transacción", cell: row => row.numero },
    ...(detailed ? [{ id: "invoice", header: "Número de factura", cell: (row: ReturnRow) => row.numero_factura ?? "—" }] : []),
    { id: "patient", header: "Paciente", cell: row => row.paciente },
    ...(detailed ? [{ id: "company", header: "Empresa / EPS", cell: (row: ReturnRow) => row.empresa }] : [{ id: "company", header: "Empresa / EPS", cell: (row: ReturnRow) => row.empresa || "Sin empresa / EPS" }]),
    { id: "reason", header: "Motivo de devolución", cell: row => <span title={row.motivo_general || row.motivos?.map(reason => reason.nombre).join(", ")} className="inline-block max-w-64 truncate">{row.motivo_general || row.motivos?.map(reason => reason.nombre).join(", ") || "—"}</span> },
    { id: "date", header: detailed ? "Fecha de creación" : "Fecha de devolución", cell: row => formatDateTime(row.fecha_creacion) },
    ...(detailed ? [{ id: "advisor", header: "Asesor responsable", cell: (row: ReturnRow) => row.asignado_a ?? "—" }] : []),
    ...(view === "gestionadas" ? [
      { id: "documents", header: "Documentos corregidos", cell: (row: ReturnRow) => (row as ReturnDetail).documentos?.filter(d => d.versiones.some(v => v.origen === "CORRECCION")).map(d => d.tipo_soporte).join(", ") || "—" },
      { id: "sender", header: "Reenviado por", cell: (row: ReturnRow) => (row as ReturnDetail).eventos?.filter(e => e.accion === "REENVIADA").at(-1)?.usuario ?? "—" },
      { id: "resent", header: "Fecha de reenvío", cell: (row: ReturnRow) => formatDateTime(row.fecha_reenvio) },
      { id: "review", header: "Resultado revisión", cell: (row: ReturnRow) => (row as ReturnDetail).resultado_revision ?? "—" },
    ] : []),
  ];

  if (detailed && canSeeCreator) columns.push({ id: "creator", header: "Auxiliar que registró", className: "whitespace-nowrap", cell: row => row.creada_por ?? "—" });

  // Same pattern in every tab: values stay on one line, the table container scrolls when space runs out.
  const widths: Record<string, string> = detailed
    ? { patient: "min-w-48", company: "min-w-48", date: "min-w-44", advisor: "min-w-40", status: "min-w-36" }
    : { kind: "min-w-32", number: "min-w-44", patient: "min-w-48", company: "min-w-48", date: "min-w-44", documents: "min-w-40", sender: "min-w-40", resent: "min-w-44", review: "min-w-40", status: "min-w-36" };
  for (const column of columns) if (widths[column.id]) column.className = `whitespace-nowrap ${widths[column.id]}`;

  return (
    <>
      <Card>
        <h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">Filtros de consulta</h2>
        <form aria-label="Filtros de consulta" onSubmit={apply} className="space-y-5">
          <div className={`grid min-w-0 grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 ${advisors ? "2xl:grid-cols-6" : "2xl:grid-cols-5"}`}>
            <DateField id={`${view}-from`} label="Fecha inicial" value={from} onChange={setFrom} />
            <DateField id={`${view}-to`} label="Fecha final" value={to} onChange={setTo} />
            <Field controlId={`${view}-kind`} className="min-w-0"><FieldLabel>Tipo de registro</FieldLabel><Select value={kind || ALL} items={kindItems} onValueChange={(value) => setKind(value === ALL ? "" : (value as RecordKind))}>
              <SelectTrigger id={`${view}-kind`} className="w-full"><SelectValue placeholder="Tipo de registro" /></SelectTrigger>
              <SelectContent>{kindItems.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
            </Select></Field>
            <Field controlId={`${view}-number`} className="min-w-0"><FieldLabel>Número de admisión o transacción</FieldLabel><Input id={`${view}-number`} name="numero_registro" type="text" autoComplete="off" inputMode="numeric" spellCheck={false} placeholder="Número de admisión o transacción" value={number} maxLength={50} onChange={(event) => setNumber(event.target.value)} /></Field>
            <Field controlId={`${view}-status`} className="min-w-0"><FieldLabel>Estado de devolución</FieldLabel><Select value={status || ALL} items={statusItems} onValueChange={(value) => setStatus(value === ALL ? "" : (value ?? ""))}>
              <SelectTrigger id={`${view}-status`} className="w-full"><SelectValue placeholder="Estado de devolución" /></SelectTrigger>
              <SelectContent>{statusItems.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
            </Select></Field>
            {advisors && <Field controlId={`${view}-advisor`} className="min-w-0"><FieldLabel>Asesor responsable</FieldLabel><Select value={advisor || ALL} items={[{ value: ALL, label: "Todos" }, ...advisors.map(a => ({ value: a.id, label: a.nombre }))]}
              onValueChange={value => setAdvisor(!value || value === ALL ? "" : value)}>
              <SelectTrigger id={`${view}-advisor`}><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value={ALL}>Todos</SelectItem>{advisors.map(a => <SelectItem key={a.id} value={a.id}>{a.nombre}</SelectItem>)}</SelectContent>
            </Select></Field>}
          </div>
          <div className="flex flex-wrap justify-end gap-3">
            <ClearButton onClear={clear} />
            <ConsultButton className="min-w-36" busy={query.loading} />
          </div>
        </form>
      </Card>
      <DataTable title="Resultados" headerAction={actions} singleLine columns={columns} rows={query.items} loading={query.loading}
        emptyState={filtered ? { title: "No hay registros con los filtros aplicados", description: "Hay filtros activos en esta pestaña. Usa «Limpiar» para ver todos los registros." } : undefined}
        error={query.error ? { message: query.error.message, onRetry: query.reload } : null}
        total={query.total} page={query.page} onPageChange={query.setPage} pageSize={query.pageSize}
        onPageSizeChange={query.setPageSize} search="" onSearchChange={query.setSearch} showSearch={false}
        getRowId={(row) => row.id} actionsPosition="start" rowActions={(row) => {
          const recordLabel = `${row.tipo_registro === "ADMISION" ? "admisión" : "transacción"} ${row.numero}`;
          const reviewing = Boolean(onReview && row.estado_revision === "PENDIENTE_REVISION");
          return <div className="flex items-center gap-2">
            <ActionIconButton label={`${reviewing ? "Revisar devolución" : "Consultar detalle"} ${recordLabel}`} tooltip={reviewing && row.es_propia ? "No puedes gestionar una devolución que creaste" : reviewing ? "Revisar devolución" : "Consultar detalle"} disabled={reviewing && row.es_propia} onClick={() => reviewing ? onReview?.(row.id) : onOpen(row.id)}><Eye aria-hidden="true" /></ActionIconButton>
            {view === "mias" && !readOnly && <ActionIconButton label={`${actionLabel} ${recordLabel}`} tooltip={actionLabel} onClick={() => navigate(`${billingSupports.path}?devolucion=${encodeURIComponent(row.id)}`)}><FilePenLine aria-hidden="true" /></ActionIconButton>}
            {detailed && view === "creadas" && !row.estado_revision && onEdit && (row.estado === "PENDIENTE" || row.estado === "EN_GESTION") && <ActionIconButton label={`Editar devolución ${recordLabel}`} tooltip="Editar devolución" onClick={() => onEdit(row.id)}><Pencil aria-hidden="true" /></ActionIconButton>}
          </div>;
        }} />
    </>
  );
}
