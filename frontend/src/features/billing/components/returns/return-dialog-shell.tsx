import type { ReactNode } from "react";
import { cn } from "@/utils";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/** Header and footer around the only scrollable region of a return dialog; sizing comes from DialogContent. */
export function ReturnDialogShell({ open, onOpenChange, closeDisabled = false, title, description, children, footer, headerIcon, footerClassName, contentClassName, wide = false }: {
  open: boolean; onOpenChange: (open: boolean) => void; closeDisabled?: boolean;
  headerIcon?: ReactNode; title: ReactNode; description: ReactNode; children: ReactNode; footer: ReactNode; footerClassName?: string; contentClassName?: string;
  /** Wide layout and footer shared by the consultation and «Crear devolución» dialogs. */
  wide?: boolean;
}) {
  return <Dialog open={open} onOpenChange={next => { if (!closeDisabled) onOpenChange(next); }}>
    <DialogContent className={cn("sm:max-w-[1200px]", wide && "w-[95vw] max-w-[95vw] sm:max-w-[min(95vw,1440px)]", contentClassName)}>
      <DialogHeader className="shrink-0">{headerIcon ? <div className="flex items-center gap-3 pe-8"><span className="rounded-xl bg-brand-50 p-3 text-brand-500 dark:bg-brand-500/15">{headerIcon}</span><div className="space-y-1"><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></div></div> : <><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></>}</DialogHeader>
      <DialogBody className="space-y-4 pe-1">{children}</DialogBody>
      <DialogFooter className={cn("flex-row flex-wrap justify-end", wide && "border-t border-gray-200 px-6 dark:border-gray-800", footerClassName)}>{footer}</DialogFooter>
    </DialogContent>
  </Dialog>;
}
