import type { ReactNode } from "react";
import { ModalShell } from "@/components/shared/modal-shell";

/** Fixed header/footer around the only scrollable region of a return dialog. Delegates to the shared ModalShell standard. */
export function ReturnDialogShell({ open, onOpenChange, closeDisabled = false, title, description, children, footer, headerIcon }: {
  open: boolean; onOpenChange: (open: boolean) => void; closeDisabled?: boolean;
  headerIcon?: ReactNode; title: ReactNode; description: ReactNode; children: ReactNode; footer: ReactNode;
}) {
  return <ModalShell open={open} onOpenChange={onOpenChange} closeDisabled={closeDisabled}
    headerIcon={headerIcon} title={title} description={description} footer={footer}>
    {children}
  </ModalShell>;
}
