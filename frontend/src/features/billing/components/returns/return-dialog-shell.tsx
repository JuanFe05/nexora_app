import type { ReactNode } from "react";
import { cn } from "@/utils";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/** Fixed header/footer around the only scrollable region of a return dialog. */
export function ReturnDialogShell({ open, onOpenChange, closeDisabled = false, title, description, children, footer, headerIcon, footerClassName, contentClassName, wide = false }: {
  open: boolean; onOpenChange: (open: boolean) => void; closeDisabled?: boolean;
  headerIcon?: ReactNode; title: ReactNode; description: ReactNode; children: ReactNode; footer: ReactNode; footerClassName?: string; contentClassName?: string;
  /** Fixed size and footer of the «Historial completo» pattern: every consultation dialog measures the same. */
  wide?: boolean;
}) {
  return <Dialog open={open} onOpenChange={next => { if (!closeDisabled) onOpenChange(next); }}>
    <DialogContent className={cn("flex max-h-[90dvh] flex-col overflow-hidden max-w-[calc(100%-2rem)] sm:max-w-[1200px]", wide && "h-[85dvh] w-[90vw] max-w-[90vw] max-h-[85dvh] sm:max-w-[min(90vw,1200px)]", contentClassName)}>
      <DialogHeader className="shrink-0">{headerIcon ? <div className="flex items-center gap-3 pe-8"><span className="rounded-xl bg-brand-50 p-3 text-brand-500 dark:bg-brand-500/15">{headerIcon}</span><div className="space-y-1"><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></div></div> : <><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></>}</DialogHeader>
      <div className="min-h-0 min-w-0 flex-1 space-y-4 overflow-x-hidden overflow-y-auto pe-1">{children}</div>
      <DialogFooter className={cn("shrink-0 flex-row justify-end", wide && "border-t border-gray-200 px-6 dark:border-gray-800", footerClassName)}>{footer}</DialogFooter>
    </DialogContent>
  </Dialog>;
}
