import { useCallback, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DataTable, usePagedQuery, type DataTableColumn } from "@/components/shared/data-table";
import { ConsultButton, ClearButton } from "@/components/shared/query-actions";
import { DateField } from "@/components/shared/date-field";
import { getReturn, listReturns } from "../../api/returns-api";
import { formatDateTime } from "../../format-datetime";
import { RETURN_STATUS_LABELS, type ReturnDetail, type ReturnFilters, type ReturnRow, type ReturnStatus, type ReturnView } from "../../return-types";
import { RECORD_KINDS, type RecordKind } from "../../support-types";
import { ReturnStatusBadge } from "./return-status-badge";

const ALL = "__all__";

export type ReturnsListProps = {
  title: string;
  view: ReturnView;
  /** Auxiliar sees invoice, EPS and assignee; the advisor sees the compact table. */
  detailed: boolean;
  statuses: readonly ReturnStatus[];
  actionLabel: string;
  onOpen: (id: string) => void;
  /** Changing this value reloads the table (after a mutation). */
  refreshKey?: number;
  actions?: ReactNode;
  advisors?: { id: string; nombre: string }[];
};

/** Filterable, server-paginated table of returns, shared by both profiles. */
export function ReturnsList({ view, detailed, statuses, actionLabel, onOpen, refreshKey = 0, actions, advisors }: ReturnsListProps) {
  const [kind, setKind] = useState<RecordKind | "">("");
  const [number, setNumber] = useState("");
  const [status, setStatus] = useState("");
  const [company, setCompany] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [advisor, setAdvisor] = useState("");
  const [applied, setApplied] = useState<ReturnFilters>({ vista: view });
  const fetcher = useCallback(async ({ limit, offset, signal }: { limit: number; offset: number; signal: AbortSignal }) => {
    void refreshKey;
    const page = await listReturns({ ...applied, limit, offset }, signal);
    if (view !== "gestionadas") return page;
    const items = await Promise.all(page.items.map(row => getReturn(row.id, signal)));
    return { ...page, items };
  }, [applied, refreshKey, view]);
  const query = usePagedQuery<ReturnRow>({ fetcher });

  function apply(event: React.FormEvent) {
    event.preventDefault();
    query.setPage(1);
    setApplied({ vista: view, tipo: kind, numero: number.trim(), estado: status, empresa: detailed ? company.trim() : "", desde: from, hasta: to, asesor: advisors ? advisor : "" });
  }
  function clear() {
    setKind(""); setNumber(""); setStatus(""); setCompany(""); setFrom(""); setTo(""); setAdvisor(""); query.setPage(1);
    setApplied({ vista: view });
  }

  const statusItems = [{ value: ALL, label: "Todos" }, ...statuses.map((value) => ({ value, label: RETURN_STATUS_LABELS[value] }))];
  const kindItems = [{ value: ALL, label: "Todos" }, ...RECORD_KINDS];

  const columns: DataTableColumn<ReturnRow>[] = [
    { id: "kind", header: "Tipo de registro", cell: row => row.tipo_registro === "ADMISION" ? "Admisión" : "Transacción" },
    { id: "number", header: "Número", cell: row => row.numero },
    ...(detailed ? [{ id: "invoice", header: "Número de factura", cell: (row: ReturnRow) => row.numero_factura ?? "—" }] : []),
    { id: "patient", header: "Paciente", cell: row => row.paciente },
    ...(detailed ? [{ id: "company", header: "Empresa / EPS", cell: (row: ReturnRow) => row.empresa }] : []),
    { id: "reason", header: "Motivo de devolución", cell: row => <span title={row.motivo_general} className="inline-block max-w-64 truncate">{row.motivo_general}</span> },
    { id: "date", header: detailed ? "Fecha de creación" : "Fecha de devolución", cell: row => formatDateTime(row.fecha_creacion) },
    ...(detailed ? [{ id: "advisor", header: "Asignado a", cell: (row: ReturnRow) => row.asignado_a ?? "—" }] : []),
    ...(view === "gestionadas" ? [
      { id: "documents", header: "Documentos corregidos", cell: (row: ReturnRow) => (row as ReturnDetail).documentos?.filter(d => d.versiones.some(v => v.origen === "CORRECCION")).map(d => d.tipo_soporte).join(", ") || "—" },
      { id: "sender", header: "Reenviado por", cell: (row: ReturnRow) => (row as ReturnDetail).eventos?.filter(e => e.accion === "REENVIADA").at(-1)?.usuario ?? "—" },
      { id: "resent", header: "Fecha de reenvío", cell: (row: ReturnRow) => formatDateTime(row.fecha_reenvio) },
      { id: "review", header: "Resultado revisión", cell: (row: ReturnRow) => (row as ReturnDetail).resultado_revision ?? "—" },
    ] : []),
    { id: "status", header: "Estado", cell: row => <div className="flex flex-col items-start gap-1"><ReturnStatusBadge status={row.estado} />{detailed && row.estado === "REENVIADA" && <span className="text-xs text-brand-600">Pendiente de revisión</span>}</div> },
  ];

  return (
    <>
      <Card>
        <h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">Filtros de consulta</h2>
        <form aria-label="Filtros de consulta" onSubmit={apply} className="space-y-5">
          <div className="grid min-w-0 grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
            <Field controlId={`${view}-kind`} className="min-w-0"><FieldLabel>Tipo de registro</FieldLabel><Select value={kind || ALL} items={kindItems} onValueChange={(value) => setKind(value === ALL ? "" : (value as RecordKind))}>
              <SelectTrigger id={`${view}-kind`} className="h-11 w-full"><SelectValue placeholder="Tipo de registro" /></SelectTrigger>
              <SelectContent>{kindItems.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
            </Select></Field>
            <Field controlId={`${view}-number`} className="min-w-0"><FieldLabel>Número de admisión o transacción</FieldLabel><Input id={`${view}-number`} placeholder="Número de admisión o transacción" value={number} maxLength={50} onChange={(event) => setNumber(event.target.value)} /></Field>
            <Field controlId={`${view}-status`} className="min-w-0"><FieldLabel>Estado</FieldLabel><Select value={status || ALL} items={statusItems} onValueChange={(value) => setStatus(value === ALL ? "" : (value ?? ""))}>
              <SelectTrigger id={`${view}-status`} className="h-11 w-full"><SelectValue placeholder="Estado" /></SelectTrigger>
              <SelectContent>{statusItems.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
            </Select></Field>
            {detailed && <Field controlId={`${view}-company`} className="min-w-0"><FieldLabel>Empresa / EPS</FieldLabel><Input id={`${view}-company`} placeholder="Empresa / EPS" value={company} maxLength={200} onChange={(event) => setCompany(event.target.value)} /></Field>}
            <DateField id={`${view}-from`} label="Fecha inicial" value={from} onChange={setFrom} />
            <DateField id={`${view}-to`} label="Fecha final" value={to} onChange={setTo} />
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
      <DataTable title="Resultados" headerAction={actions} columns={columns} rows={query.items} loading={query.loading}
        error={query.error ? { message: query.error.message, onRetry: query.reload } : null}
        total={query.total} page={query.page} onPageChange={query.setPage} pageSize={query.pageSize}
        onPageSizeChange={query.setPageSize} search="" onSearchChange={query.setSearch} showSearch={false}
        getRowId={(row) => row.id} rowActions={(row) => <Button type="button" size="sm" variant="outline"
          aria-label={`${actionLabel} ${row.tipo_registro === "ADMISION" ? "admisión" : "transacción"} ${row.numero}`}
          onClick={() => onOpen(row.id)}>{actionLabel}</Button>} />
    </>
  );
}
