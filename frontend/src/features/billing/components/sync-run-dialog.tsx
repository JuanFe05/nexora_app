import type { RefObject } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableContainer, TableHeader, TableRow } from "@/components/ui/table";
import { ApiError } from "@/lib/http/api-error";
import { getSyncRun } from "../api/billing-api";
import { useSyncPolling, useSyncQuery } from "../hooks/use-sync-query";
import { historyColumns } from "../sync-display";
import { counterColumns, entityLabels, errorMessage, formatTimestamp, isActiveRun } from "../sync-format";
import { ErrorCell, StatusBadge } from "./sync-cells";
import type { SyncRun } from "../sync-types";

const entityHeaders = ["Entidad", "Orden", "Estado", ...counterColumns.map(([, label]) => label), "Inicio", "Fin", "Mensaje de error"];

function RunDetails({ id }: { id: SyncRun["id"] }) {
  const { data, error, loading, pending, reload } = useSyncQuery(id, getSyncRun);
  const missing = error instanceof ApiError && error.status === 404;
  useSyncPolling(!missing && isActiveRun(data?.estado), () => { if (!pending) reload(); });
  return (
    <div className="min-w-0 space-y-4 overflow-y-auto p-1">
      {loading && <p role="status">Cargando el detalle…</p>}
      {Boolean(error) && (
        <div className="space-y-2">
          <p role="alert" className="text-red-700 dark:text-red-300">{missing ? "No se encontró esta ejecución." : errorMessage(error, "No se pudo consultar el detalle.")}</p>
          {!missing && <Button type="button" variant="outline" disabled={pending} onClick={reload}>Reintentar</Button>}
        </div>
      )}
      {!missing && data && (
        <>
          <dl className="grid grid-cols-2 gap-4 rounded-xl bg-gray-50 p-4 sm:grid-cols-3 lg:grid-cols-4 dark:bg-white/5">
            {historyColumns.map(column => (
              <div key={column.id} className="min-w-0"><dt className="font-medium">{column.header}</dt><dd>{column.cell(data)}</dd></div>
            ))}
            <div><dt className="font-medium">Solicitud</dt><dd>{formatTimestamp(data.solicitada_en)}</dd></div>
          </dl>
          {data.detalle.length === 0 ? <p>Aún no hay resultados por entidad.</p> : (
            <TableContainer>
              <Table aria-label="Resultados por entidad">
                <TableHeader>
                  <TableRow>{entityHeaders.map(label => <TableCell key={label} isHeader>{label}</TableCell>)}</TableRow>
                </TableHeader>
                <TableBody>
                  {[...data.detalle].sort((left, right) => left.orden - right.orden).map(row => (
                    <TableRow key={row.entidad}>
                      <TableCell>{entityLabels[row.entidad]}</TableCell>
                      <TableCell>{row.orden}</TableCell>
                      <TableCell><StatusBadge status={row.estado} /></TableCell>
                      {counterColumns.map(([field]) => <TableCell key={field}>{row[field]}</TableCell>)}
                      <TableCell>{formatTimestamp(row.iniciada_en)}</TableCell>
                      <TableCell>{formatTimestamp(row.finalizada_en)}</TableCell>
                      <TableCell><ErrorCell message={row.mensaje_error} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </>
      )}
    </div>
  );
}

export function SyncRunDialog({ id, onClose, trigger }: { id: SyncRun["id"] | null; onClose: () => void; trigger: RefObject<HTMLButtonElement | null> }) {
  return (
    <Dialog open={id !== null} onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent finalFocus={trigger} className="max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden sm:max-w-5xl">
        <DialogHeader className="pe-7">
          <DialogTitle>Detalle de ejecución {id}</DialogTitle>
          <DialogDescription>Consulta los resultados y los errores de cada entidad procesada.</DialogDescription>
        </DialogHeader>
        {id !== null && <RunDetails key={id} id={id} />}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Cerrar detalle</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
