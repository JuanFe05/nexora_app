import { useRef, useState } from "react";
import { DataTable } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { PageMeta } from "@/components/shared/page-meta";
import { useToast } from "@/components/shared/toast/use-toast";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/features/auth/use-auth";
import { PERMISSIONS } from "@/features/auth/permissions";
import { useViewportFill } from "@/components/layout/app-layout/viewport-fill";
import { RefreshCwIcon } from "@/icons";
import { getSyncRuns, getSyncSchedule } from "../api/billing-api";
import { ManualSyncDialog } from "../components/manual-sync-dialog";
import { SyncRunDialog } from "../components/sync-run-dialog";
import { SyncScheduleCard } from "../components/sync-schedule-card";
import { useSyncPolling, useSyncQuery } from "../hooks/use-sync-query";
import { billingSync } from "../resources";
import { historyColumns } from "../sync-display";
import { errorMessage, isActiveRun } from "../sync-format";
import type { SyncRun } from "../sync-types";

const description = "Consulta el historial de ejecuciones de sincronización.";
const ignoreSearch = () => undefined;

export function BillingSyncPage() {
  const { hasPermission } = useAuth();
  const canExecute = hasPermission(PERMISSIONS.facturacionSincronizacionEjecutar);
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [manual, setManual] = useState({ open: false, session: 0 });
  const [selected, setSelected] = useState<SyncRun["id"] | null>(null);
  const detailTrigger = useRef<HTMLButtonElement>(null);
  const refreshButton = useRef<HTMLButtonElement>(null);
  const pagination = new URLSearchParams({ limit: String(pageSize), offset: String((page - 1) * pageSize) });
  const history = useSyncQuery(pagination.toString(), getSyncRuns);
  const schedule = useSyncQuery("schedule", getSyncSchedule);
  const rows = history.data?.items ?? [];
  const historyError = history.error ? errorMessage(history.error, "No se pudo consultar el historial.") : undefined;

  function refresh() {
    history.reload();
    schedule.reload();
  }

  useSyncPolling(rows.some(row => isActiveRun(row.estado)), () => {
    if (!history.pending) history.reload();
    if (!schedule.pending) schedule.reload();
  });

  useViewportFill();

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <PageMeta description={description} />
      <div className="flex shrink-0 flex-wrap items-start justify-between gap-4">
        <PageHeader title={billingSync.title} description={description} icon={RefreshCwIcon} />
        {canExecute && <Button type="button" onClick={event => {
          event.currentTarget.focus();
          setManual(current => ({ open: true, session: current.session + 1 }));
        }}>Sincronización manual</Button>}
      </div>
      {!canExecute && (
        <p className="rounded-lg bg-gray-100 p-4 text-sm text-gray-700 dark:bg-white/5 dark:text-gray-300">
          La sincronización aún no está habilitada desde esta pantalla.
        </p>
      )}
      <SyncScheduleCard schedule={schedule.data} loading={schedule.loading}
        error={schedule.error ? errorMessage(schedule.error, "No se pudo consultar la programación.") : undefined} />
      {history.data && historyError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{historyError}</p>}
      <DataTable
        compact
        stableQueryLayout
        fillHeight
        title={billingSync.title}
        columns={historyColumns}
        rows={rows}
        getRowId={row => row.id}
        loading={history.loading}
        error={!history.data && historyError ? { message: historyError, onRetry: refresh } : null}
        total={history.data?.total ?? 0}
        page={page}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={size => { setPage(1); setPageSize(size); }}
        showSearch={false}
        search=""
        onSearchChange={ignoreSearch}
        headerAction={<Button ref={refreshButton} type="button" variant="outline" onClick={refresh}>Actualizar</Button>}
        rowActions={row => <Button type="button" variant="outline" size="sm" aria-label={`Ver detalle de la ejecución ${row.id}`}
          onClick={event => { detailTrigger.current = event.currentTarget; setSelected(row.id); }}>Ver detalle</Button>}
      />
      {canExecute && manual.session > 0 && <ManualSyncDialog key={manual.session} open={manual.open}
        onClose={() => setManual(current => ({ ...current, open: false }))}
        onAccepted={() => {
          toast.success("La solicitud de sincronización fue registrada.");
          refresh();
        }} />}
      <SyncRunDialog id={selected} trigger={detailTrigger} onClose={() => {
        if (!detailTrigger.current?.isConnected) detailTrigger.current = refreshButton.current;
        setSelected(null);
      }} />
    </div>
  );
}
