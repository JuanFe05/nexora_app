import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableContainer, TableHeader, TableRow } from "@/components/ui/table";
import { InlineAlert } from "@/components/shared/inline-alert";
import { listReturns } from "../../api/returns-api";
import { formatDateTime } from "../../format-datetime";
import { RETURN_STATUS_LABELS, type ReturnFilters, type ReturnPage, type ReturnRow, type ReturnStatus, type ReturnView } from "../../return-types";
import { RECORD_KINDS, type RecordKind } from "../../support-types";
import { errorMessage } from "../../sync-format";
import { ReturnStatusBadge } from "./return-status-badge";

const PAGE_SIZE = 10;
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
};

/** Filterable, server-paginated table of returns, shared by both profiles. */
export function ReturnsList({ title, view, detailed, statuses, actionLabel, onOpen, refreshKey = 0, actions }: ReturnsListProps) {
  const [kind, setKind] = useState<RecordKind | "">("");
  const [number, setNumber] = useState("");
  const [status, setStatus] = useState("");
  const [company, setCompany] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [offset, setOffset] = useState(0);
  const [applied, setApplied] = useState<ReturnFilters>({ vista: view });
  const [page, setPage] = useState<ReturnPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);

  const load = useCallback(async () => {
    const current = ++request.current;
    setLoading(true);
    setError(null);
    try {
      const result = await listReturns({ ...applied, limit: PAGE_SIZE, offset });
      if (current === request.current) setPage(result);
    } catch (cause) {
      if (current === request.current) setError(errorMessage(cause, "No se pudieron cargar las devoluciones."));
    } finally {
      if (current === request.current) setLoading(false);
    }
  }, [applied, offset]);

  useEffect(() => { void load(); }, [load, refreshKey]);

  function apply(event: React.FormEvent) {
    event.preventDefault();
    setOffset(0);
    setApplied({ vista: view, tipo: kind, numero: number.trim(), estado: status, empresa: detailed ? company.trim() : "", desde: from, hasta: to });
  }
  function clear() {
    setKind(""); setNumber(""); setStatus(""); setCompany(""); setFrom(""); setTo(""); setOffset(0);
    setApplied({ vista: view });
  }

  const total = page?.total ?? 0;
  const rows = page?.items ?? [];
  const statusItems = [{ value: ALL, label: "Todos" }, ...statuses.map((value) => ({ value, label: RETURN_STATUS_LABELS[value] }))];
  const kindItems = [{ value: ALL, label: "Todos" }, ...RECORD_KINDS];
  const label = (id: string) => `${title}: ${id}`;

  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">{title}</h2>
        {actions}
      </div>
      <form aria-label={`Filtros de ${title}`} onSubmit={apply} className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Select value={kind || ALL} items={kindItems} onValueChange={(value) => setKind(value === ALL ? "" : (value as RecordKind))}>
          <SelectTrigger aria-label={label("Tipo de registro")} className="h-11 w-full"><SelectValue placeholder="Tipo de registro" /></SelectTrigger>
          <SelectContent>{kindItems.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
        </Select>
        <Input aria-label={label("Número")} placeholder="Número de admisión o transacción" value={number} maxLength={50} onChange={(event) => setNumber(event.target.value)} />
        <Select value={status || ALL} items={statusItems} onValueChange={(value) => setStatus(value === ALL ? "" : (value ?? ""))}>
          <SelectTrigger aria-label={label("Estado")} className="h-11 w-full"><SelectValue placeholder="Estado" /></SelectTrigger>
          <SelectContent>{statusItems.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
        </Select>
        {detailed && <Input aria-label={label("Empresa / EPS")} placeholder="Empresa / EPS" value={company} maxLength={200} onChange={(event) => setCompany(event.target.value)} />}
        <Input type="date" aria-label={label("Desde")} value={from} onChange={(event) => setFrom(event.target.value)} />
        <Input type="date" aria-label={label("Hasta")} value={to} onChange={(event) => setTo(event.target.value)} />
        <div className="flex gap-2 lg:col-span-2">
          <Button type="submit" size="lg">Filtrar</Button>
          <Button type="button" size="lg" variant="outline" onClick={clear}>Limpiar</Button>
        </div>
      </form>
      {error && <InlineAlert variant="error" className="mb-3">{error}</InlineAlert>}
      <TableContainer aria-busy={loading}>
        <Table aria-label={title}>
          <TableHeader>
            <TableRow>
              <TableCell isHeader>Tipo de registro</TableCell>
              <TableCell isHeader>Número</TableCell>
              {detailed && <TableCell isHeader>Número de factura</TableCell>}
              <TableCell isHeader>Paciente</TableCell>
              {detailed && <TableCell isHeader>Empresa / EPS</TableCell>}
              <TableCell isHeader>Motivo de devolución</TableCell>
              <TableCell isHeader>{detailed ? "Fecha de creación" : "Fecha de devolución"}</TableCell>
              {detailed && <TableCell isHeader>Asignado a</TableCell>}
              <TableCell isHeader>Estado</TableCell>
              <TableCell isHeader>Acciones</TableCell>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row: ReturnRow) => (
              <TableRow key={row.id}>
                <TableCell>{row.tipo_registro === "ADMISION" ? "Admisión" : "Transacción"}</TableCell>
                <TableCell>{row.numero}</TableCell>
                {detailed && <TableCell>{row.numero_factura ?? "—"}</TableCell>}
                <TableCell>{row.paciente}</TableCell>
                {detailed && <TableCell>{row.empresa}</TableCell>}
                <TableCell className="max-w-64 truncate" title={row.motivo_general}>{row.motivo_general}</TableCell>
                <TableCell>{formatDateTime(row.fecha_creacion)}</TableCell>
                {detailed && <TableCell>{row.asignado_a ?? "—"}</TableCell>}
                <TableCell>
                  <div className="flex flex-col items-start gap-1">
                    <ReturnStatusBadge status={row.estado} />
                    {detailed && row.estado === "REENVIADA" && <span className="text-xs text-brand-600 dark:text-brand-400">Pendiente de revisión</span>}
                  </div>
                </TableCell>
                <TableCell>
                  <Button type="button" size="sm" variant="outline" aria-label={`${actionLabel} ${row.tipo_registro === "ADMISION" ? "admisión" : "transacción"} ${row.numero}`} onClick={() => onOpen(row.id)}>{actionLabel}</Button>
                </TableCell>
              </TableRow>
            ))}
            {!loading && rows.length === 0 && (
              <TableRow><TableCell colSpan={detailed ? 10 : 7} className="text-center text-gray-500">No hay devoluciones para mostrar.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
      <div className="mt-3 flex items-center justify-between text-sm text-gray-500 dark:text-gray-400">
        <span aria-live="polite">{loading ? <Spinner /> : `${total} devolución(es)`}</span>
        <div className="flex gap-2">
          <Button type="button" size="sm" variant="outline" disabled={offset === 0 || loading} onClick={() => setOffset(Math.max(offset - PAGE_SIZE, 0))}>Anterior</Button>
          <Button type="button" size="sm" variant="outline" disabled={offset + PAGE_SIZE >= total || loading} onClick={() => setOffset(offset + PAGE_SIZE)}>Siguiente</Button>
        </div>
      </div>
    </Card>
  );
}
