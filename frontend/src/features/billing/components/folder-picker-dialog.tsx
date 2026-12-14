import { useCallback, useEffect, useState } from "react";
import { ChevronRight, Folder, FolderOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/utils";
import { browseFolders, type FolderEntry } from "../api/storage-api";
import { errorMessage } from "../sync-format";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialPath?: string | null;
  onConfirm: (path: string) => void;
};

type NodeProps = { entry: FolderEntry; depth: number; selected: string | null; onSelect: (path: string) => void };

/** One directory of the tree; children are loaded from the backend the first time it is expanded. */
function FolderNode({ entry, depth, selected, onSelect }: NodeProps) {
  const [expanded, setExpanded] = useState(false);
  const [children, setChildren] = useState<FolderEntry[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();

  async function toggle() {
    if (expanded) { setExpanded(false); return; }
    setExpanded(true);
    if (children) return;
    setLoading(true);
    setError(undefined);
    try {
      setChildren(await browseFolders(entry.ruta));
    } catch (cause) {
      setError(errorMessage(cause, "No se pudo leer la carpeta."));
    } finally {
      setLoading(false);
    }
  }

  const isSelected = selected === entry.ruta;
  return (
    <li role="none">
      <div role="treeitem" aria-expanded={expanded} aria-selected={isSelected} style={{ paddingInlineStart: `${depth * 16}px` }}
        className={cn("flex items-center gap-1 rounded-lg", isSelected && "bg-brand-50 dark:bg-brand-500/15")}>
        <Button type="button" variant="ghost" size="icon-xs" aria-label={`${expanded ? "Contraer" : "Expandir"} ${entry.nombre}`} onClick={() => void toggle()}>
          <ChevronRight aria-hidden="true" className={cn("size-4 transition-transform", expanded && "rotate-90")} />
        </Button>
        <button type="button" onClick={() => onSelect(entry.ruta)} title={entry.ruta}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-start text-sm text-gray-800 hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-brand-500 dark:text-white/90 dark:hover:bg-white/5">
          {expanded ? <FolderOpen aria-hidden="true" className="size-4 shrink-0 text-brand-500" /> : <Folder aria-hidden="true" className="size-4 shrink-0 text-gray-400" />}
          <span className="truncate">{entry.nombre}</span>
        </button>
      </div>
      {expanded && (
        <ul role="group" className="flex flex-col">
          {loading && <li role="none" className="flex items-center gap-2 py-1 text-xs text-gray-500" style={{ paddingInlineStart: `${(depth + 1) * 16 + 8}px` }}><Spinner /> Cargando…</li>}
          {error && <li role="none" className="py-1 text-xs text-red-500 dark:text-red-400" style={{ paddingInlineStart: `${(depth + 1) * 16 + 8}px` }}>{error}</li>}
          {children?.length === 0 && <li role="none" className="py-1 text-xs text-gray-500" style={{ paddingInlineStart: `${(depth + 1) * 16 + 8}px` }}>Sin subcarpetas.</li>}
          {children?.map((child) => <FolderNode key={child.ruta} entry={child} depth={depth + 1} selected={selected} onSelect={onSelect} />)}
        </ul>
      )}
    </li>
  );
}

/** Folder explorer backed by the API: only directories are offered, starting from the typed network path. */
export function FolderPickerDialog({ open, onOpenChange, initialPath, onConfirm }: Props) {
  const [roots, setRoots] = useState<FolderEntry[] | null>(null);
  const [error, setError] = useState<string>();
  const [selected, setSelected] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(undefined);
    try {
      // The typed UNC path is the starting point; without it, only server-configured local roots exist.
      const typed = initialPath?.trim();
      setRoots(typed ? [{ nombre: typed, ruta: typed }] : await browseFolders());
    } catch (cause) {
      setError(errorMessage(cause, "No se pudieron consultar las carpetas disponibles."));
    }
  }, [initialPath]);

  useEffect(() => {
    if (!open) return;
    setSelected(initialPath ?? null);
    void load();
  }, [open, initialPath, load]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Seleccionar carpeta de destino</DialogTitle>
          <DialogDescription>Explore el recurso compartido y elija la carpeta donde NEXORA guardará los soportes.</DialogDescription>
        </DialogHeader>
        <div className="max-h-72 overflow-y-auto rounded-lg border border-gray-200 p-2 dark:border-gray-800">
          {!roots && !error && <p role="status" className="flex items-center gap-2 p-2 text-sm text-gray-500"><Spinner /> Cargando carpetas…</p>}
          {error && <p role="alert" className="p-2 text-sm text-red-500 dark:text-red-400">{error}</p>}
          {roots?.length === 0 && <p className="p-2 text-sm text-gray-500 dark:text-gray-400">Escriba primero la ruta de red del recurso (por ejemplo \\\\servidor\\recurso) y vuelva a abrir el explorador.</p>}
          {roots && roots.length > 0 && (
            <ul role="tree" aria-label="Carpetas disponibles" className="flex flex-col">
              {roots.map((root) => <FolderNode key={root.ruta} entry={root} depth={0} selected={selected} onSelect={setSelected} />)}
            </ul>
          )}
        </div>
        <dl className="grid gap-1 text-sm sm:grid-cols-[9rem_minmax(0,1fr)]">
          <dt className="text-xs text-gray-500 dark:text-gray-400">Carpeta seleccionada</dt>
          <dd className="break-all text-gray-800 dark:text-white/90">{selected ? (selected.split(/[\\/]/).filter(Boolean).pop() ?? selected) : "Ninguna"}</dd>
          <dt className="text-xs text-gray-500 dark:text-gray-400">Ruta completa</dt>
          <dd className="break-all font-mono text-gray-800 dark:text-white/90">{selected ?? "—"}</dd>
        </dl>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button type="button" disabled={!selected} onClick={() => selected && onConfirm(selected)}>Confirmar selección</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
