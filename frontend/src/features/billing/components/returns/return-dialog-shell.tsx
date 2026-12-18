import type { ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/** Fixed header/footer around the only scrollable region of a return dialog. */
export function ReturnDialogShell({ open, onOpenChange, closeDisabled = false, title, description, children, footer }: {
  open: boolean; onOpenChange: (open: boolean) => void; closeDisabled?: boolean;
  title: ReactNode; description: ReactNode; children: ReactNode; footer: ReactNode;
}) {
  return <Dialog open={open} onOpenChange={next => { if (!closeDisabled) onOpenChange(next); }}>
    <DialogContent className="flex max-h-[90dvh] flex-col overflow-hidden max-w-[calc(100%-2rem)] sm:max-w-[1200px]">
      <DialogHeader className="shrink-0"><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
      <div className="min-h-0 min-w-0 flex-1 space-y-4 overflow-x-hidden overflow-y-auto pe-1">{children}</div>
      <DialogFooter className="shrink-0 flex-row justify-end">{footer}</DialogFooter>
    </DialogContent>
  </Dialog>;
}
