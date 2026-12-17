import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { Link } from "react-router";
import { cn } from "@/utils";

/** TailAdmin "Default Link" with a leading arrow, for returning to the parent list without a button container. */
export function BackLink({ to, children, disabled = false, className }: { to: string; children: ReactNode; disabled?: boolean; className?: string }) {
  return <Link to={to} aria-disabled={disabled || undefined} tabIndex={disabled ? -1 : undefined}
    onClick={event => { if (disabled) event.preventDefault(); }}
    className={cn("inline-flex w-fit items-center gap-1.5 self-start text-sm font-medium text-brand-500 outline-none hover:text-brand-600 hover:underline focus-visible:rounded-sm focus-visible:ring-3 focus-visible:ring-brand-500/20 aria-disabled:pointer-events-none aria-disabled:opacity-50 dark:text-brand-400 dark:hover:text-brand-300", className)}>
    <ArrowLeft aria-hidden="true" className="size-4" />{children}
  </Link>;
}
