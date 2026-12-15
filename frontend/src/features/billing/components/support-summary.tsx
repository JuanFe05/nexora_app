import { Download, FileText, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatDateTime } from "../format-datetime";
import type { FileImportItem } from "@/components/shared/file-import";
import { formatSize, type StoredSupport } from "../support-types";

type Props = {
  selected: FileImportItem[];
  stored: StoredSupport[];
  canDelete: boolean;
  onView: (support: StoredSupport) => void;
  onDelete: (support: StoredSupport) => void;
  onRemove: (id: string) => void;
};

const selectedState = { selected: "Pendiente de envío", uploading: "Procesando", success: "Enviado", invalid: "Con error", failed: "Error de envío" } as const;

/** Section 4: browser selection (not sent yet) kept apart from files confirmed in the NAS. */
export function SupportSummary({ selected, stored, canDelete, onView, onDelete, onRemove }: Props) {
  return (
    <Card aria-label="Resumen de soportes" className="gap-4">
      <h2 className="text-lg font-semibold text-gray-800 dark:text-white/90">Soportes seleccionados y cargados</h2>
      <div className="grid gap-6 lg:grid-cols-2">
        <div>
          <h3 className="mb-2 text-sm font-semibold text-gray-700 dark:text-gray-300">Seleccionados en el navegador ({selected.length})</h3>
          {selected.length === 0 ? <p className="text-sm text-gray-500 dark:text-gray-400">No hay archivos seleccionados.</p> : (
            <ul className="divide-y divide-gray-100 dark:divide-gray-800">
              {selected.map((item) => (
                <li key={item.id} className="flex items-center gap-3 py-2">
                  <Badge variant="brand">{item.slotId}</Badge>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-gray-800 dark:text-white/90">{item.file.name}</p>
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
            </ul>
          )}
        </div>
        <div>
          <h3 className="mb-2 text-sm font-semibold text-gray-700 dark:text-gray-300">Almacenados ({stored.length})</h3>
          {stored.length === 0 ? <p className="text-sm text-gray-500 dark:text-gray-400">Aún no hay soportes almacenados.</p> : (
            <ul className="divide-y divide-gray-100 dark:divide-gray-800">
              {stored.map((support) => (
                <li key={support.id} className="flex items-center gap-3 py-2">
                  <Badge variant="success">{support.tipo_soporte}</Badge>
                  <FileText aria-hidden="true" className="size-4 shrink-0 text-red-500" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-gray-800 dark:text-white/90">{support.nombre_archivo}</p>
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
            </ul>
          )}
        </div>
      </div>
    </Card>
  );
}
