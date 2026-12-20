import type { ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/** Fixed header/footer around the only scrollable region of a return dialog. */
export function ReturnDialogShell({ open, onOpenChange, closeDisabled = false, title, description, children, footer, headerIcon }: {
  open: boolean; onOpenChange: (open: boolean) => void; closeDisabled?: boolean;
  headerIcon?: ReactNode; title: ReactNode; description: ReactNode; children: ReactNode; footer: ReactNode;
}) {
  return <Dialog open={open} onOpenChange={next => { if (!closeDisabled) onOpenChange(next); }}>
    <DialogContent className="flex max-h-[90dvh] flex-col overflow-hidden max-w-[calc(100%-2rem)] sm:max-w-[1200px]">
      <DialogHeader className="shrink-0">{headerIcon ? <div className="flex items-center gap-3 pe-8"><span className="rounded-xl bg-brand-50 p-3 text-brand-500 dark:bg-brand-500/15">{headerIcon}</span><div className="space-y-1"><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></div></div> : <><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></>}</DialogHeader>
      <div className="min-h-0 min-w-0 flex-1 space-y-4 overflow-x-hidden overflow-y-auto pe-1">{children}</div>
      <DialogFooter className="shrink-0 flex-row justify-end">{footer}</DialogFooter>
    </DialogContent>
  </Dialog>;
}
