import { Download, FileStack, FileText, Trash2 } from "lucide-react";
import { useId, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "../format-datetime";
import type { FileImportItem } from "@/components/shared/file-import";
import { formatSize, type StoredSupport } from "../support-types";
import { Panel } from "./record-information";

type Props = {
  selected: FileImportItem[];
  stored: StoredSupport[];
  canDelete: boolean;
  onView: (support: StoredSupport) => void;
  onDelete: (support: StoredSupport) => void;
  onRemove: (id: string) => void;
};

const selectedState = { selected: "Pendiente de envío", uploading: "Procesando", success: "Enviado", invalid: "Con error", failed: "Error de envío" } as const;

const rowClass = "flex min-w-0 items-center gap-3 rounded-lg border border-gray-200 bg-white px-3 py-2.5 dark:border-gray-800 dark:bg-white/3";

/** One titled block of files, with its own empty message. */
function FileGroup({ title, empty, children }: { title: string; empty?: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="min-w-0 rounded-xl bg-gray-50 p-4 dark:bg-white/3">
      <h4 id={id} className="mb-3 text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">{title}</h4>
      {empty ? <p className="text-sm text-gray-500 dark:text-gray-400">{empty}</p> : <ul className="space-y-2">{children}</ul>}
    </section>
  );
}

/** Section 4: browser selection (not sent yet) kept apart from files confirmed in the NAS. */
export function SupportSummary({ selected, stored, canDelete, onView, onDelete, onRemove }: Props) {
  return (
    <Panel id="support-summary-title" aria-label="Resumen de soportes" title="Soportes seleccionados y cargados"
      description="Archivos pendientes de envío y soportes ya almacenados." icon={<FileStack className="size-4" />} className="shrink-0">
      <div className="@container p-4 sm:p-6">
        <div className="grid min-w-0 items-start gap-4 @3xl:grid-cols-2">
          <FileGroup title={`Seleccionados en el navegador (${selected.length})`} empty={selected.length === 0 ? "No hay archivos seleccionados." : undefined}>
            {selected.map((item) => (
              <li key={item.id} className={rowClass}>
                <Badge variant="brand">{item.slotId}</Badge>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-gray-800 dark:text-white/90">{item.file.name}</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">{formatSize(item.file.size)}</p>
                </div>
                <Badge variant={item.status === "invalid" || item.status === "failed" ? "error" : item.status === "success" ? "success" : "info"}>{selectedState[item.status]}</Badge>
                {item.status !== "uploading" && item.status !== "success" && (
                  <Button type="button" variant="ghost" size="icon-xs" aria-label={`Quitar ${item.file.name} de la selección`} onClick={() => onRemove(item.id)}>
                    <Trash2 aria-hidden="true" className="size-4" />
                  </Button>
                )}
              </li>
            ))}
          </FileGroup>
          <FileGroup title={`Almacenados (${stored.length})`} empty={stored.length === 0 ? "Aún no hay soportes almacenados." : undefined}>
            {stored.map((support) => (
              <li key={support.id} className={rowClass}>
                <Badge variant="success">{support.tipo_soporte}</Badge>
                <FileText aria-hidden="true" className="size-4 shrink-0 text-red-500" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-gray-800 dark:text-white/90">{support.nombre_archivo}</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {formatSize(support.tamano_bytes)} · {support.usuario_envia ?? "—"} · {formatDateTime(support.fecha_envio)}
                  </p>
                </div>
                <Button type="button" variant="ghost" size="icon-xs" aria-label={`Ver ${support.nombre_archivo}`} onClick={() => onView(support)}>
                  <Download aria-hidden="true" className="size-4" />
                </Button>
                {canDelete && (
                  <Button type="button" variant="ghost" size="icon-xs" aria-label={`Eliminar ${support.nombre_archivo}`} onClick={() => onDelete(support)}>
                    <Trash2 aria-hidden="true" className="size-4" />
                  </Button>
                )}
              </li>
            ))}
          </FileGroup>
        </div>
      </div>
    </Panel>
  );
}
