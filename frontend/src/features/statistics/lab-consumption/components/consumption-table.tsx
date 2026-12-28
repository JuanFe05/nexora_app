import { useState, type ReactNode } from "react";
import { DEFAULT_PAGE_SIZE, ColumnVisibilityMenu, DataTable, type DataTableColumn } from "@/components/shared/data-table";
const ignoreSearch = () => {};
export function ConsumptionTable<Row>({ title, rows, columns, visible, onVisibleChange, exportAction, error, loading = false, singleLine = false, emptyTitle = `No hay registros de ${title}.` }: {
  title: string; rows: Row[]; columns: (DataTableColumn<Row> & { label: string })[]; visible: string[]; onVisibleChange: (value: string[]) => void; exportAction: ReactNode; loading?: boolean; /** One line per cell with ellipsis and full-value tooltip; off for other modules. */ singleLine?: boolean; emptyTitle?: string; error?: { message: string; onRetry: () => void } | null;
}) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const start = (page - 1) * pageSize;
  const pageRows = rows.slice(start, start + pageSize);
  return <DataTable title={title} singleLine={singleLine} columns={columns.filter(({ id }) => visible.includes(id))} rows={pageRows} getRowId={(row) => start + pageRows.indexOf(row)} loading={loading} stableQueryLayout error={error} total={rows.length} page={page} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} search="" onSearchChange={ignoreSearch} showSearch={false} headerAction={<><ColumnVisibilityMenu columns={columns} value={visible} onChange={onVisibleChange} />{exportAction}</>} emptyState={{ title: emptyTitle, description: "Prueba con otro período o modifica los filtros." }} />;
}
