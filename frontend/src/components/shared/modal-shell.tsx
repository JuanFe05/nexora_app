import type { ReactNode } from "react";
import { cn } from "@/utils";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export type ModalShellProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Cuando es true, el modal no se cierra (Escape, clic fuera, botón X) mientras una operación está en curso. */
  closeDisabled?: boolean;
  /** Icono de la cabecera (opcional). */
  headerIcon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  /** Acciones del pie, alineadas a la derecha. */
  footer: ReactNode;
  /** Ancho del modal. Por defecto, el estándar NEXORA de modales de flujo. */
  className?: string;
};

/**
 * Estándar NEXORA para modales de flujo: ancho y alto fijos, cabecera con icono,
 * cuerpo con scroll interno y pie con acciones alineadas.
 * Opt-in: los módulos que ya tienen su propio diálogo (p. ej. FormDialog) no se alteran.
 */
export function ModalShell({ open, onOpenChange, closeDisabled = false, headerIcon, title, description, children, footer, className }: ModalShellProps) {
  return (
    <Dialog open={open} onOpenChange={next => { if (!closeDisabled) onOpenChange(next); }}>
      <DialogContent
        className={cn("flex max-h-[90dvh] max-w-[calc(100%-2rem)] flex-col overflow-hidden sm:max-w-[1200px]", className)}
        aria-busy={closeDisabled}
      >
        <DialogHeader className="shrink-0">
          {headerIcon ? (
            <div className="flex items-center gap-3 pe-8">
              <span className="rounded-xl bg-brand-50 p-3 text-brand-500 dark:bg-brand-500/15">{headerIcon}</span>
              <div className="space-y-1">
                <DialogTitle>{title}</DialogTitle>
                {description ? <DialogDescription>{description}</DialogDescription> : null}
              </div>
            </div>
          ) : (
            <>
              <DialogTitle>{title}</DialogTitle>
              {description ? <DialogDescription>{description}</DialogDescription> : null}
            </>
          )}
        </DialogHeader>
        <div className="min-h-0 min-w-0 flex-1 space-y-4 overflow-x-hidden overflow-y-auto pe-1">{children}</div>
        <DialogFooter className="shrink-0 flex-row justify-end gap-3 border-t border-gray-200 pt-4 dark:border-gray-800">{footer}</DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
