// Layout adaptado de TailAdmin Free (MIT), table-three/transaction-table.tsx.
import type { Key, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/utils";
import { RefreshCwIcon } from "@/icons";
import { CardHeader, type DataTableHeaderProps } from "./card-header";
import { CardFooter } from "./card-footer";
import { useErrorToast } from "../toast/use-error-toast";
import { EmptyState, type EmptyStateText } from "./empty-state";

export type DataTableColumn<TRow> = {
  id: string;
  header: ReactNode;
  cell: (row: TRow) => ReactNode;
  className?: string;
  srOnlyHeader?: boolean;
};
export type DataTableProps<TRow> = Omit<DataTableHeaderProps, "pageSizeOptions"> & {
  pageSizeOptions?: readonly number[];
  columns: readonly DataTableColumn<TRow>[];
  rows: readonly TRow[];
  loading: boolean;
  error?: { message: string; onRetry: () => void } | null;
  total: number;
  page: number;
  onPageChange: (page: number) => void;
  rowActions?: (row: TRow) => ReactNode;
  getRowId: (row: TRow) => Key;
  emptyState?: EmptyStateText;
  /** Smaller table typography for dense reports. */
  compact?: boolean;
  /** Shows the report query status in the header and excludes stale totals after an error. */
  stableQueryLayout?: boolean;
  /** Content-sized card that never grows past its flex parent: rows scroll inside the table only when they do not fit. */
  fillHeight?: boolean;
};

export function DataTable<TRow>({ columns, rows, loading, error, total, page, onPageChange, rowActions, getRowId, emptyState = { title: "No hay registros", description: "Los registros aparecerán aquí." }, pageSizeOptions = [10, 25, 50, 100], compact = false, stableQueryLayout = false, fillHeight = false, ...header }: DataTableProps<TRow>) {
  const colSpan = columns.length + (rowActions ? 1 : 0);
  // Los errores de consulta se comunican con una alerta; la tabla solo ofrece reintentar.
  useErrorToast(error?.message);
  return (
    <section className={cn("overflow-hidden rounded-2xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-white/3", fillHeight && "flex max-h-full min-h-0 flex-col")}>
      <CardHeader {...header} description={stableQueryLayout && loading ? "Consultando registros…" : header.description} pageSizeOptions={pageSizeOptions} />
      <div className={cn("custom-scrollbar w-full", fillHeight ? "min-h-0 overflow-auto" : "overflow-x-auto")}>
        <Table aria-label={header.title} aria-busy={loading}>
          <TableHeader className={cn("border-y border-gray-100 dark:border-gray-800", fillHeight && "sticky top-0 z-10 bg-white dark:bg-gray-900")}>
            <TableRow>
              {columns.map(column => <TableCell key={column.id} isHeader className={cn("h-11 px-5 py-3 text-start font-normal whitespace-nowrap text-gray-500 sm:px-6 dark:text-gray-400", compact ? "text-xs" : "text-sm", column.className)}><span className={column.srOnlyHeader ? "sr-only" : undefined}>{column.header}</span></TableCell>)}
              {rowActions && <TableCell isHeader className="px-5 py-3 sm:px-6"><span className="sr-only">Acciones</span></TableCell>}
            </TableRow>
          </TableHeader>
          <TableBody className="divide-y divide-gray-100 dark:divide-gray-800">
            {loading ? <TableRow><TableCell colSpan={colSpan} className="px-6 py-12 text-center text-sm text-gray-500 dark:text-gray-400"><span className="animate-pulse">Cargando registros…</span></TableCell></TableRow>
              : error ? <TableRow><TableCell colSpan={colSpan} className="px-6 py-12 text-center"><div className="flex items-center justify-center"><Button type="button" variant="outline" size="icon-sm" aria-label="Reintentar" title="Reintentar" onClick={error.onRetry}><RefreshCwIcon aria-hidden="true" className="size-4" /></Button></div></TableCell></TableRow>
              : rows.length === 0 ? <EmptyState colSpan={colSpan} {...(header.search.trim() ? { title: "No se encontraron resultados", description: "Prueba con otra búsqueda." } : emptyState)} />
              : rows.map(row => <TableRow key={getRowId(row)}>
                {columns.map(column => <TableCell key={column.id} className={cn("px-5 sm:px-6 text-gray-700 dark:text-gray-300", compact ? "py-3 text-xs" : "py-4 text-sm", column.className)}>{column.cell(row)}</TableCell>)}
                {rowActions && <TableCell className="px-5 py-4 sm:px-6"><div className="flex items-center justify-end gap-1">{rowActions(row)}</div></TableCell>}
              </TableRow>)}
          </TableBody>
        </Table>
      </div>
      <CardFooter total={stableQueryLayout && error ? 0 : total} page={stableQueryLayout && error ? 1 : page} pageSize={header.pageSize} onPageChange={onPageChange} loading={loading} />
    </section>
  );
}
