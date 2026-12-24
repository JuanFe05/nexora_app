// Layout adaptado de TailAdmin Free (MIT), table-three/transaction-table.tsx.
import { isValidElement, type Key, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/utils";
import { RefreshCwIcon } from "@/icons";
import { CardHeader, type DataTableHeaderProps } from "./card-header";
import { CardFooter } from "./card-footer";
import { useErrorToast } from "../toast/use-error-toast";
import { PAGE_SIZE_OPTIONS } from "./page-size";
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
  /** Places the actions column before the data columns (visible header) instead of after them. */
  actionsPosition?: "start" | "end";
  getRowId: (row: TRow) => Key;
  emptyState?: EmptyStateText;
  /** Shows the report query status in the header and excludes stale totals after an error. */
  stableQueryLayout?: boolean;
  /** Content-sized card that never grows past its flex parent: rows scroll inside the table only when they do not fit. */
  fillHeight?: boolean;
  /** Each record stays on one line: no wrapping, long text is truncated with an ellipsis and its full text is the tooltip. */
  singleLine?: boolean;
};

/** Plain text of a rendered cell, used for the tooltip of truncated content. */
function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return "";
}

export function DataTable<TRow>({ columns, rows, loading, error, total, page, onPageChange, rowActions, actionsPosition = "end", singleLine = false, getRowId, emptyState = { title: "No hay registros", description: "Los registros aparecerán aquí." }, pageSizeOptions = PAGE_SIZE_OPTIONS, stableQueryLayout = false, fillHeight = false, ...header }: DataTableProps<TRow>) {
  const actionsFirst = actionsPosition === "start";
  const colSpan = columns.length + (rowActions ? 1 : 0);
  // Los errores de consulta se comunican con una alerta; la tabla solo ofrece reintentar.
  useErrorToast(error?.message);
  return (
    <section className={cn("overflow-hidden rounded-2xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-white/3", fillHeight && "flex max-h-full min-h-0 flex-col")}>
      <CardHeader {...header} description={stableQueryLayout && loading ? "Consultando registros…" : header.description} pageSizeOptions={pageSizeOptions} />
      <div className={cn("w-full", fillHeight ? "min-h-0 overflow-auto" : "overflow-x-auto")}>
        <Table aria-label={header.title} aria-busy={loading}>
          <TableHeader className={cn(fillHeight && "sticky top-0 z-10 bg-white dark:bg-gray-900")}>
            <TableRow>
              {rowActions && actionsFirst && <TableCell isHeader className="w-px whitespace-nowrap">Acciones</TableCell>}
              {columns.map(column => <TableCell key={column.id} isHeader className={cn(column.className, singleLine && "whitespace-nowrap")}><span className={column.srOnlyHeader ? "sr-only" : undefined}>{column.header}</span></TableCell>)}
              {rowActions && !actionsFirst && <TableCell isHeader><span className="sr-only">Acciones</span></TableCell>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? <TableRow><TableCell colSpan={colSpan} className="h-auto py-12 text-center text-gray-500 dark:text-gray-400"><span className="animate-pulse">Cargando registros…</span></TableCell></TableRow>
              : error ? <TableRow><TableCell colSpan={colSpan} className="h-auto py-12 text-center"><div className="flex items-center justify-center"><Button type="button" variant="outline" size="icon-sm" aria-label="Reintentar" title="Reintentar" onClick={error.onRetry}><RefreshCwIcon aria-hidden="true" className="size-4" /></Button></div></TableCell></TableRow>
              : rows.length === 0 ? <EmptyState colSpan={colSpan} {...(header.search.trim() ? { title: "No se encontraron resultados", description: "Prueba con otra búsqueda." } : emptyState)} />
              : rows.map(row => <TableRow key={getRowId(row)}>
                {rowActions && actionsFirst && <TableCell className="w-px whitespace-nowrap"><div className="flex items-center justify-start gap-1">{rowActions(row)}</div></TableCell>}
                {columns.map(column => {
                  const content = column.cell(row);
                  if (!singleLine) return <TableCell key={column.id} className={column.className}>{content}</TableCell>;
                  const text = textOf(content);
                  return <TableCell key={column.id} className={cn(column.className, "whitespace-nowrap")}>
                    <div className="max-w-xs truncate" title={text || undefined}>{content}</div>
                  </TableCell>;
                })}
                {rowActions && !actionsFirst && <TableCell><div className="flex items-center justify-end gap-1">{rowActions(row)}</div></TableCell>}
              </TableRow>)}
          </TableBody>
        </Table>
      </div>
      <CardFooter total={stableQueryLayout && error ? 0 : total} page={stableQueryLayout && error ? 1 : page} pageSize={header.pageSize} onPageChange={onPageChange} loading={loading} />
    </section>
  );
}
