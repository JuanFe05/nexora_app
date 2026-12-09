import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Check, Copy, Folder, FolderSearch, Info, Save, ShieldCheck, TriangleAlert } from "lucide-react";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { PageHeader } from "@/components/shared/page-header";
import { PageMeta } from "@/components/shared/page-meta";
import { useToast } from "@/components/shared/toast/use-toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { PERMISSIONS } from "@/features/auth/permissions";
import { useAuth } from "@/features/auth/use-auth";
import { getStorage, saveStorage, validateStorage, type StorageConfig, type StorageValidation } from "../api/storage-api";
import { FolderPickerDialog } from "../components/folder-picker-dialog";
import { formatDateTime } from "../format-datetime";
import { errorMessage } from "../sync-format";

const description = "Configure la carpeta de red donde se almacenarán los soportes del módulo de Envío de Soportes.";
const notes = [
  "La carpeta debe estar compartida en la red.",
  "El servidor de NEXORA debe tener acceso de lectura y escritura.",
  "Los cambios de ubicación se aplicarán a los nuevos envíos.",
  "Los archivos existentes no se moverán automáticamente.",
];

type Status = "configured" | "unset" | "unavailable" | "checking" | "error";
const statusBadge: Record<Status, { text: string; variant: "success" | "neutral" | "error" | "brand" | "warning" }> = {
  configured: { text: "Configurado", variant: "success" },
  unset: { text: "Sin configurar", variant: "neutral" },
  unavailable: { text: "No disponible", variant: "error" },
  checking: { text: "Validando", variant: "brand" },
  error: { text: "Error de acceso", variant: "warning" },
};

function CopyButton({ value, label }: { value: string; label: string }) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("No se pudo copiar al portapapeles.");
    }
  }
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger render={<Button type="button" variant="ghost" size="icon-xs" aria-label={label} onClick={() => void copy()} />}>
          {copied ? <Check aria-hidden="true" className="size-4 text-green-600" /> : <Copy aria-hidden="true" className="size-4" />}
        </TooltipTrigger>
        <TooltipContent>{copied ? "Copiado" : label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

function Row({ label, children, copy }: { label: string; children: ReactNode; copy?: { value: string; label: string } }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[10rem_minmax(0,1fr)] sm:items-center">
      <dt className="text-xs text-gray-500 dark:text-gray-400">{label}</dt>
      <dd className="flex min-w-0 items-center gap-1 break-all text-sm text-gray-800 dark:text-white/90">
        <span className="min-w-0">{children}</span>
        {copy && <CopyButton value={copy.value} label={copy.label} />}
      </dd>
    </div>
  );
}

/** Storage destination: one card. The share is configured on the server; the folder is chosen here. */
export default function StorageSettingsPage() {
  const toast = useToast();
  const { hasPermission } = useAuth();
  const canManage = hasPermission(PERMISSIONS.facturacionAlmacenamientoGestionar);
  const [config, setConfig] = useState<StorageConfig | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [result, setResult] = useState<StorageValidation | null>(null);
  const [checking, setChecking] = useState(false);
  const [accessError, setAccessError] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      setConfig(await getStorage());
    } catch (cause) {
      toast.error(errorMessage(cause, "No se pudo consultar la configuración de almacenamiento."));
    }
  }, [toast]);
  useEffect(() => { void load(); }, [load]);

  const target = pending ?? config?.ruta_raiz ?? null;
  const noShares = config !== null && !config.recursos_autorizados;
  // The badge only says «Configurado» when the backend reported the saved path as reachable.
  const saved: Status = !config?.ruta_raiz ? "unset" : config.disponible ? "configured" : "unavailable";
  const status: Status = checking ? "checking" : accessError ? "error" : !pending && result ? (result.valida ? "configured" : "unavailable") : saved;
  const badge = statusBadge[status];
  const share = config?.recurso_compartido ?? null;
  const folder = pending
    ? (share && pending.startsWith(share) ? pending.slice(share.length).replace(/^[\\/]+/, "") || "(raíz del recurso)" : pending)
    : config?.carpeta_destino || (config?.ruta_raiz ? "(raíz del recurso)" : null);
  const problem = result && !result.valida ? result.mensaje : !pending && config?.ruta_raiz && !config.disponible ? config.mensaje : null;

  function choose(path: string) {
    setPending(path);
    setResult(null);
    setAccessError(false);
    setPickerOpen(false);
  }

  async function check() {
    if (!target) return;
    setChecking(true);
    setAccessError(false);
    try {
      setResult(await validateStorage(target));
    } catch (cause) {
      setResult(null);
      setAccessError(true);
      toast.error(errorMessage(cause, "No se pudo validar el acceso."));
    } finally {
      setChecking(false);
    }
  }

  async function save() {
    if (!pending) return;
    setSaving(true);
    try {
      setConfig(await saveStorage(pending));
      toast.success("La carpeta de destino fue actualizada. Los archivos existentes no se movieron.");
      setPending(null);
      setResult(null);
    } catch (cause) {
      toast.error(errorMessage(cause, "No se pudo guardar la configuración."));
    } finally {
      setConfirmOpen(false);
      setSaving(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <PageMeta description={description} />
      <PageHeader icon={<Folder />} title="Ruta de almacenamiento" description={description} />
      {!config && <p role="status" className="flex items-center gap-2 text-sm text-gray-500"><Spinner /> Cargando…</p>}
      {config && (
        <Card role="region" aria-label="Almacenamiento de soportes" className="max-w-5xl">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">Almacenamiento de soportes</h2>
            <Badge variant={badge.variant} aria-live="polite">{badge.text}</Badge>
          </div>
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_17rem]">
            <dl className="flex min-w-0 flex-col gap-3">
              <Row label="Ubicación compartida" copy={share ? { value: share, label: "Copiar ubicación compartida" } : undefined}>{share ?? "Sin autorizar"}</Row>
              <Row label="Carpeta de destino">{folder ?? "Sin configurar"}</Row>
              <Row label="Ruta completa" copy={target ? { value: target, label: "Copiar ruta completa" } : undefined}>
                <span className="font-mono">{target ?? "Sin configurar"}</span>
              </Row>
              <Row label="Última actualización">
                {config.fecha_actualizacion ? `${formatDateTime(config.fecha_actualizacion)}${config.usuario_actualiza ? ` · ${config.usuario_actualiza}` : ""}` : "—"}
              </Row>
              {pending && <Row label="Cambio pendiente"><span className="text-amber-700 dark:text-amber-400">Sin guardar: valide el acceso y guarde.</span></Row>}
              {result?.valida && <p role="status" className="text-sm text-green-700 dark:text-green-400">{result.mensaje}</p>}
              {problem && (
                <p className="flex items-center gap-2 text-sm text-red-600 dark:text-red-400">
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger render={<button type="button" aria-label={problem} className="rounded text-amber-500 focus-visible:outline-2 focus-visible:outline-brand-500" />}>
                        <TriangleAlert aria-hidden="true" className="size-4" />
                      </TooltipTrigger>
                      <TooltipContent>{problem}</TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                  <span role="alert">{problem}</span>
                </p>
              )}
              {noShares && <p role="alert" className="text-sm text-amber-700 dark:text-amber-400">No hay recursos compartidos autorizados. Primero debe configurarse el acceso al recurso compartido desde el servidor.</p>}
            </dl>
            <aside aria-label="Información importante" className="h-fit rounded-lg border border-gray-200 bg-gray-50 p-3 dark:border-gray-800 dark:bg-white/3">
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-gray-700 dark:text-gray-300"><Info aria-hidden="true" className="size-4" /> Información importante</h3>
              <ul className="flex list-disc flex-col gap-1.5 ps-4 text-xs text-gray-600 dark:text-gray-400">
                {notes.map((note) => <li key={note}>{note}</li>)}
              </ul>
            </aside>
          </div>
          {canManage && (
            <div className="flex flex-wrap justify-end gap-3">
              <Button type="button" size="lg" variant="outline" disabled={noShares || saving} onClick={() => setPickerOpen(true)}>
                <FolderSearch aria-hidden="true" /> Cambiar carpeta
              </Button>
              <Button type="button" size="lg" variant="outline" disabled={!target || checking || saving} onClick={() => void check()}>
                {checking ? <Spinner /> : <ShieldCheck aria-hidden="true" />} Validar acceso
              </Button>
              <Button type="button" size="lg" disabled={!pending || !result?.valida || saving || checking} onClick={() => setConfirmOpen(true)}>
                <Save aria-hidden="true" /> Guardar cambios
              </Button>
            </div>
          )}
        </Card>
      )}
      <FolderPickerDialog open={pickerOpen} onOpenChange={setPickerOpen} initialPath={target} onConfirm={choose} />
      <ConfirmDialog open={confirmOpen} onOpenChange={(open) => { if (!saving) setConfirmOpen(open); }} title="Guardar nueva carpeta de destino"
        description={<>Los nuevos envíos se guardarán en <span className="break-all font-mono">{pending}</span>. Los archivos existentes no se moverán.</>}
        confirmLabel="Guardar" pending={saving} pendingLabel="Guardando…" onConfirm={() => void save()} />
    </div>
  );
}
