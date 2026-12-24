import { useCallback, useEffect, useState, type ReactNode } from "react";
import { FileText, Folder, FolderSearch, Info, RotateCcw, Save, Eraser, PlugZap } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { PageMeta } from "@/components/shared/page-meta";
import { ClearButton } from "@/components/shared/query-actions";
import { useToast } from "@/components/shared/toast/use-toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { PERMISSIONS } from "@/features/auth/permissions";
import { useAuth } from "@/features/auth/use-auth";
import { getStorage, saveStorage, validateStorage, type StorageConfig, type StorageInput, type StorageValidation } from "../api/storage-api";
import { FolderPickerDialog } from "../components/folder-picker-dialog";
import { formatDateTime } from "../format-datetime";
import { errorMessage } from "../sync-format";
import { COMPANY_VAR, RECORD_VAR, patternError, previewTree, renamePatternFolder, type RecordKind } from "../storage-patterns";

const description = "Configura la carpeta principal y las rutas donde se organizarán los soportes documentales.";
const notes = [
  "Indique la ruta de red (UNC) de la carpeta, por ejemplo \\\\192.0.0.5\\publica\\FELIPE\\Pruebas. El servidor de NEXORA debe tener acceso de lectura y escritura con las credenciales de su servicio.",
  "Use «Probar conexión» antes de guardar: verifica que la ruta exista y que se pueda escribir.",
  "Los cambios se aplican solo a los nuevos envíos; los archivos existentes no se moverán automáticamente.",
  "Las variables son datos del sistema y deben conservarse en el patrón.",
  "Las carpetas se crean automáticamente cuando son necesarias.",
];

const STATUS_BADGES: Record<string, { text: string; variant: "success" | "error" | "warning" | "neutral" }> = {
  disponible: { text: "Disponible", variant: "success" },
  desconectada: { text: "Desconectada", variant: "error" },
  sin_permisos: { text: "Sin permisos", variant: "error" },
  credenciales: { text: "Credenciales rechazadas", variant: "error" },
  recurso_no_existe: { text: "Recurso no encontrado", variant: "error" },
  carpeta_no_existe: { text: "Carpeta no encontrada", variant: "error" },
  sin_configurar: { text: "Sin configurar", variant: "neutral" },
};
const statusBadge = (estado: string) => STATUS_BADGES[estado] ?? { text: "Error de acceso", variant: "error" as const };

const toDraft = (config: StorageConfig): StorageInput => ({
  ruta_raiz: config.ruta_raiz ?? "",
  carpeta_admisiones: config.carpeta_admisiones, patron_admisiones: config.patron_admisiones,
  carpeta_transacciones: config.carpeta_transacciones, patron_transacciones: config.patron_transacciones,
  carpeta_correcciones: config.carpeta_correcciones,
});

const CARD_CLASS = "flex min-w-0 flex-col gap-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-theme-xs dark:border-gray-800 dark:bg-white/[0.03]";
const ICON_CLASS = "flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-500 dark:bg-brand-500/10 dark:text-brand-400";
const PREVIEW_CLASS = "max-h-48 overflow-auto rounded-xl bg-gray-50 p-3 font-mono text-xs text-gray-700 dark:bg-white/3 dark:text-gray-300";

/** Same layout as the backend: the correction folder goes right after the company folder. */
function correctionPatternFor(pattern: string, folder: string): string {
  const parts = pattern.split("/").filter(Boolean);
  const cut = parts.findIndex((part) => part.includes(COMPANY_VAR)) + 1;
  return [...parts.slice(0, cut), folder.trim() || "correcciones", ...parts.slice(cut)].join("/") + "/";
}

const kinds: { kind: RecordKind; title: string; description: string; folder: keyof StorageInput; pattern: keyof StorageInput; folderLabel: string; patternLabel: string }[] = [
  { kind: "admision", title: "Ruta de admisiones", description: "Define cómo se organizarán las carpetas correspondientes a las admisiones.", folder: "carpeta_admisiones", pattern: "patron_admisiones", folderLabel: "Carpeta principal de admisiones", patternLabel: "Patrón de carpeta de cada admisión" },
  { kind: "transaccion", title: "Ruta de transacciones", description: "Define cómo se organizarán las carpetas correspondientes a las transacciones.", folder: "carpeta_transacciones", pattern: "patron_transacciones", folderLabel: "Carpeta principal de transacciones", patternLabel: "Patrón de carpeta de cada transacción" },
];

function Section({ title, description: text, children, label }: { title: string; description?: string; children: ReactNode; label: string }) {
  return (
    <Card role="region" aria-label={label} className="min-w-0">
      <div>
        <h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">{title}</h2>
        {text && <p className="text-sm text-gray-500 dark:text-gray-400">{text}</p>}
      </div>
      {children}
    </Card>
  );
}

/** Storage settings: root folder plus admissions/transactions folder patterns, saved in one operation. */
export default function StorageSettingsPage() {
  const toast = useToast();
  const { hasPermission } = useAuth();
  const canManage = hasPermission(PERMISSIONS.facturacionAlmacenamientoGestionar);
  const [config, setConfig] = useState<StorageConfig | null>(null);
  const [draft, setDraft] = useState<StorageInput | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<StorageValidation | null>(null);

  const load = useCallback(async () => {
    try {
      const loaded = await getStorage();
      setConfig(loaded);
      setDraft(toDraft(loaded));
    } catch (cause) {
      toast.error(errorMessage(cause, "No se pudo consultar la configuración de almacenamiento."));
    }
  }, [toast]);
  useEffect(() => { void load(); }, [load]);

  if (!config || !draft) {
    return (
      <div className="flex min-w-0 flex-col gap-6">
        <PageMeta description={description} />
        <PageHeader icon={<Folder />} title="Ruta de almacenamiento" description={description} />
        <p role="status" className="flex items-center gap-2 text-sm text-gray-500"><Spinner /> Cargando…</p>
      </div>
    );
  }

  const saved = toDraft(config);
  const dirty = (Object.keys(saved) as (keyof StorageInput)[]).some((key) => saved[key] !== draft[key]);
  const errors = Object.fromEntries(kinds.map((k) => [k.kind, patternError(k.kind, draft[k.folder], draft[k.pattern])])) as Record<RecordKind, string | null>;
  const rootMissing = !draft.ruta_raiz.trim();
  const admissionCorrection = correctionPatternFor(draft.patron_admisiones, draft.carpeta_correcciones);
  const transactionCorrection = correctionPatternFor(draft.patron_transacciones, draft.carpeta_correcciones);
  const savedStatus = statusBadge(config.ruta_raiz ? config.estado : "sin_configurar");
  const problem = config.ruta_raiz && !config.disponible ? config.mensaje : null;
  const change = (patch: Partial<StorageInput>) => { setTest(null); setDraft({ ...draft, ...patch }); };

  async function testConnection() {
    if (!draft) return;
    setTesting(true);
    setTest(null);
    try {
      setTest(await validateStorage({ ...draft, ruta_raiz: draft.ruta_raiz.trim() }));
    } catch (cause) {
      setTest({ valida: false, estado: "error", mensaje: errorMessage(cause, "No se pudo probar la conexión.") });
    } finally {
      setTesting(false);
    }
  }

  async function save() {
    if (!draft) return;
    setSaving(true);
    try {
      const updated = await saveStorage({ ...draft, ruta_raiz: draft.ruta_raiz.trim() });
      setConfig(updated);
      setDraft(toDraft(updated));
      toast.success("La configuración de almacenamiento fue actualizada. Los archivos existentes no se movieron.");
    } catch (cause) {
      toast.error(errorMessage(cause, "No se pudo guardar la configuración."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex w-full min-w-0 flex-col gap-6">
      <PageMeta description={description} />
      <PageHeader icon={<Folder />} title="Ruta de almacenamiento" description={description} />

      <Section label="Carpeta principal" title="Carpeta principal" description="Raíz desde donde se generarán las carpetas de cada empresa.">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={savedStatus.variant} aria-live="polite">{savedStatus.text}</Badge>
          {dirty && <Badge variant="warning">Cambios sin guardar</Badge>}
        </div>
        <aside aria-label="Información importante" className="rounded-xl border border-gray-200 bg-gray-50 p-4 dark:border-gray-800 dark:bg-white/3">
          <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-gray-700 dark:text-gray-300"><Info aria-hidden="true" className="size-4 shrink-0 text-brand-500" /> Información importante</h3>
          <ul className="space-y-1.5 ps-6 text-sm text-gray-600 dark:text-gray-400 [&>li]:list-disc [&>li]:break-words">
            {notes.map((note) => <li key={note}>{note}</li>)}
          </ul>
        </aside>
        <Field controlId="storage-root">
          <FieldLabel>Ruta de la carpeta principal</FieldLabel>
          <Input value={draft.ruta_raiz} disabled={!canManage || saving} className="font-mono" placeholder="Ej. \\192.0.0.5\publica\FELIPE\Pruebas"
            onChange={(event) => change({ ruta_raiz: event.target.value })} />
        </Field>
        {problem && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{problem}</p>}
        {test && <p role={test.valida ? "status" : "alert"} className={test.valida ? "text-sm text-green-700 dark:text-green-400" : "text-sm text-red-600 dark:text-red-400"}>{test.mensaje}</p>}
        {canManage && (
          <div className="flex flex-wrap gap-3">
            <Button type="button" variant="outline" size="xl" disabled={saving} onClick={() => setPickerOpen(true)}><FolderSearch aria-hidden="true" /> Seleccionar carpeta</Button>
            <ClearButton size="xl" icon={<Eraser aria-hidden="true" />} disabled={rootMissing || saving} onClear={() => change({ ruta_raiz: "" })} />
            <Button type="button" variant="outline" size="xl" disabled={rootMissing || saving || testing} onClick={() => void testConnection()}>{testing ? <Spinner /> : <PlugZap aria-hidden="true" />} Probar conexión</Button>
          </div>
        )}
      </Section>

      <Section label="Configuración de rutas" title="Configuración de rutas" description={`Variables del sistema: ${COMPANY_VAR}, ${RECORD_VAR.admision} y ${RECORD_VAR.transaccion}. No se pueden sustituir por otros valores.`}>
        <div className="grid gap-6 md:grid-cols-2">
          {kinds.map((k) => (
            <section key={k.kind} aria-label={k.title} className={CARD_CLASS}>
              <div className="flex min-w-0 items-start gap-3">
                <span aria-hidden="true" className={ICON_CLASS}><Folder className="size-5" /></span>
                <div className="min-w-0">
                  <h3 className="font-semibold text-gray-800 dark:text-white/90">{k.title}</h3>
                  <p className="text-sm text-gray-500 dark:text-gray-400">{k.description}</p>
                </div>
              </div>
              <Field controlId={`storage-${k.kind}-folder`}>
                <FieldLabel>{k.folderLabel}</FieldLabel>
                <Input value={draft[k.folder]} disabled={!canManage || saving}
                  onChange={(event) => change({ [k.folder]: event.target.value, [k.pattern]: renamePatternFolder(draft[k.pattern], draft[k.folder], event.target.value) })} />
              </Field>
              <Field controlId={`storage-${k.kind}-pattern`}>
                <FieldLabel>{k.patternLabel}</FieldLabel>
                <Input value={draft[k.pattern]} disabled={!canManage || saving} className="font-mono" aria-invalid={Boolean(errors[k.kind])}
                  onChange={(event) => change({ [k.pattern]: event.target.value })} />
              </Field>
              {errors[k.kind] && <p role="alert" className="text-sm text-red-500 dark:text-red-400">{errors[k.kind]}</p>}
              <div>
                <h4 className="mb-1 flex items-center gap-2 text-xs font-medium text-gray-500 dark:text-gray-400"><FileText aria-hidden="true" className="size-3.5" /> Vista previa</h4>
                <pre aria-label={`Vista previa de ${k.title.toLowerCase()}`} className={PREVIEW_CLASS}>
                  {errors[k.kind] ? "Corrige el patrón para ver la vista previa." : previewTree(k.kind, draft[k.pattern], draft.ruta_raiz)}
                </pre>
              </div>
            </section>
          ))}
          <section aria-label="Carpeta de correcciones" className={`${CARD_CLASS} md:col-span-2`}>
            <div className="flex min-w-0 items-start gap-3">
              <span aria-hidden="true" className={ICON_CLASS}><FolderSearch className="size-5" /></span>
              <div className="min-w-0">
                <h3 className="font-semibold text-gray-800 dark:text-white/90">Carpeta de correcciones</h3>
                <p className="text-sm text-gray-500 dark:text-gray-400">Guarda los soportes reenviados en una carpeta aparte, sin sufijo de versión.</p>
              </div>
            </div>
            <Field controlId="storage-correction-folder" className="w-full md:w-[calc(50%-0.75rem)]">
              <FieldLabel>Carpeta principal de correcciones</FieldLabel>
              <Input id="storage-correction-folder" value={draft.carpeta_correcciones} maxLength={120} disabled={!canManage || saving}
                onChange={(event) => change({ carpeta_correcciones: event.target.value })} />
            </Field>
            <div className="grid gap-6 md:grid-cols-2">
              <div className="flex min-w-0 flex-col gap-4">
                <Field controlId="storage-correction-admision-pattern">
                  <FieldLabel>Ruta de admisiones reenviadas</FieldLabel>
                  <Input id="storage-correction-admision-pattern" value={admissionCorrection} readOnly className="font-mono" />
                </Field>
                <div>
                  <h4 className="mb-1 flex items-center gap-2 text-xs font-medium text-gray-500 dark:text-gray-400"><FileText aria-hidden="true" className="size-3.5" /> Vista previa</h4>
                  <pre aria-label="Vista previa de correcciones de admisiones" className={PREVIEW_CLASS}>
                    {previewTree("admision", admissionCorrection, draft.ruta_raiz)}
                  </pre>
                </div>
              </div>
              <div className="flex min-w-0 flex-col gap-4 border-gray-200 md:border-l md:pl-6 dark:border-gray-800">
                <Field controlId="storage-correction-transaccion-pattern">
                  <FieldLabel>Ruta de transacciones reenviadas</FieldLabel>
                  <Input id="storage-correction-transaccion-pattern" value={transactionCorrection} readOnly className="font-mono" />
                </Field>
                <div>
                  <h4 className="mb-1 flex items-center gap-2 text-xs font-medium text-gray-500 dark:text-gray-400"><FileText aria-hidden="true" className="size-3.5" /> Vista previa</h4>
                  <pre aria-label="Vista previa de correcciones de transacciones" className={PREVIEW_CLASS}>
                    {previewTree("transaccion", transactionCorrection, draft.ruta_raiz)}
                  </pre>
                </div>
              </div>
            </div>
          </section>
        </div>
        <p className="text-xs text-gray-500 dark:text-gray-400">Los ejemplos son ilustrativos: al guardar soportes se usan los datos reales de cada empresa, admisión y transacción.</p>
      </Section>

      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-200 pt-4 dark:border-gray-800">
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Última actualización: {config.fecha_actualizacion ? `${formatDateTime(config.fecha_actualizacion)}${config.usuario_actualiza ? ` · ${config.usuario_actualiza}` : ""}` : "—"}
        </p>
        {canManage && (
          <div className="ml-auto flex flex-wrap justify-end gap-3">
            <Button type="button" variant="outline" size="xl" disabled={!dirty || saving} onClick={() => setDraft(toDraft(config))}><RotateCcw aria-hidden="true" /> Descartar cambios</Button>
            <Button type="button" size="xl" disabled={!dirty || saving || rootMissing || Boolean(errors.admision || errors.transaccion)} onClick={() => void save()}>
              {saving ? <Spinner /> : <Save aria-hidden="true" />} Guardar configuración
            </Button>
          </div>
        )}
      </footer>
      <FolderPickerDialog open={pickerOpen} onOpenChange={setPickerOpen} initialPath={draft.ruta_raiz || null} onConfirm={(path) => { change({ ruta_raiz: path }); setPickerOpen(false); }} />
    </div>
  );
}
