import { useEffect, useState } from "react";
import { PageHeader } from "@/components/shared/page-header";
import { formatFileSize } from "@/components/shared/file-import";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PulseIcon } from "@/icons";
import { reportError } from "../../shared/report-utils";
import { sivigilaJsonApi } from "../api/sivigila-json-api";
import { ImportDialog } from "../components/import-dialog";
import { REGIMES } from "../regimes";
import type { ImportStatus } from "../types";

type State = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; files: ImportStatus };

export default function SivigilaJsonPage() {
  const [state, setState] = useState<State>({ status: "loading" });
  const [revision, setRevision] = useState(0);
  const [controller, setController] = useState<AbortController | null>(null);
  const reload = () => setRevision((value) => value + 1);

  useEffect(() => {
    const request = new AbortController();
    sivigilaJsonApi.fetchStatus(request.signal)
      .then((files) => { if (!request.signal.aborted) setState({ status: "ready", files }); })
      .catch((error: Error) => { if (!request.signal.aborted) setState({ status: "error", message: reportError(error) }); });
    return () => request.abort();
  }, [revision]);

  // Refresh when the first conserved file expires, so the page never shows a file the server dropped.
  useEffect(() => {
    if (state.status !== "ready") return;
    const expirations = Object.values(state.files).flatMap((file) => (file ? [Date.parse(file.expira_en)] : []));
    if (expirations.length === 0) return;
    const delay = Math.min(Math.max(Math.min(...expirations) - Date.now(), 0) + 1000, 2 ** 31 - 1);
    const timer = setTimeout(() => setRevision((value) => value + 1), delay);
    return () => clearTimeout(timer);
  }, [state]);

  useEffect(() => () => controller?.abort(), [controller]);

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader icon={<PulseIcon />} title="Notificación SIVIGILA JSON" description="Importa los archivos JSON de los regímenes Subsidiado y Contributivo para la notificación SIVIGILA." />
      <Card className="flex flex-wrap items-center justify-end gap-3">
        <Button type="button" size="lg" className="min-w-36" disabled={state.status !== "ready"} onClick={() => setController(new AbortController())}>Importar archivos</Button>
      </Card>
      <Card>
        <h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">Estado de importación</h2>
        {state.status === "loading" && <p role="status" className="text-sm text-gray-500 dark:text-gray-400">Consultando archivos importados…</p>}
        {state.status === "error" && (
          <div className="flex flex-wrap items-center gap-3">
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">{state.message}</p>
            <Button type="button" variant="outline" onClick={() => { setState({ status: "loading" }); reload(); }}>Reintentar</Button>
          </div>
        )}
        {state.status === "ready" && (
          <div className="grid gap-4 md:grid-cols-2">
            {REGIMES.map(({ id, title }) => {
              const file = state.files[id];
              return (
                <div key={id} role="group" aria-label={title} className="min-w-0 space-y-2 rounded-xl border border-gray-200 p-4 dark:border-gray-800">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-gray-800 dark:text-white/90">{title}</h3>
                    <Badge variant={file ? "success" : "neutral"}>{file ? "Importado" : "Sin importar"}</Badge>
                  </div>
                  {file ? (
                    <div className="text-sm text-gray-500 dark:text-gray-400">
                      <p className="break-all">{file.nombre} · {formatFileSize(file.tamano)}</p>
                      <p>Factura {file.num_factura} · {file.total_usuarios} usuarios</p>
                      <p className="text-xs">Disponible hasta las {new Date(file.expira_en).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" })}.</p>
                    </div>
                  ) : <p className="text-sm text-gray-500 dark:text-gray-400">No se ha importado ningún archivo.</p>}
                </div>
              );
            })}
          </div>
        )}
      </Card>
      {controller && (
        <ImportDialog
          controller={controller} onClose={() => { controller.abort(); setController(null); }} onFailed={reload}
          onImported={(regime, file) => setState((current) => (current.status === "ready" ? { status: "ready", files: { ...current.files, [regime]: file } } : current))}
        />
      )}
    </div>
  );
}
