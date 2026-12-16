import type { ComponentProps, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

type ConsultButtonProps = Omit<ComponentProps<typeof Button>, "type" | "children"> & {
  /** Visible label; defaults to «Consultar» so every module shares the same action. */
  label?: string;
  /** True while the query runs: shows the spinner, marks the button busy and blocks duplicates. */
  busy?: boolean;
  /** Replaces the label while busy (for example «Consultando…»). */
  busyLabel?: string;
  /** Optional leading icon, hidden while busy (the spinner takes its place). */
  icon?: ReactNode;
};

/** Submit action of a query form. Shared by every module; only the label changes by context. Default size `lg` (h-11) matches Input, Select and DateField. */
export function ConsultButton({ label = "Consultar", busy = false, busyLabel, icon, disabled, ...props }: ConsultButtonProps) {
  return (
    <Button type="submit" size="lg" disabled={disabled || busy} aria-busy={busy} {...props}>
      {busy ? <Spinner aria-hidden="true" role="presentation" /> : icon}
      {busy && busyLabel ? busyLabel : label}
    </Button>
  );
}

type ClearButtonProps = Omit<ComponentProps<typeof Button>, "type" | "children" | "onClick" | "variant"> & {
  label?: string;
  /** Optional leading icon. */
  icon?: ReactNode;
  onClear: () => void;
  /** Optional tooltip text; when set, the button is wrapped in a tooltip trigger. */
  tooltip?: ReactNode;
  wrapperClassName?: string;
};

/** Reset action of a query form, always the neutral secondary (outline) style. The caller decides which fields and states it resets. */
export function ClearButton({ label = "Limpiar", icon, onClear, tooltip, wrapperClassName, ...props }: ClearButtonProps) {
  const button = <Button type="button" variant="outline" size="lg" onClick={onClear} {...props}>{icon}{label}</Button>;
  if (!tooltip) return button;
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger render={<span className={wrapperClassName ?? "block"} />}>{button}</TooltipTrigger>
        <TooltipContent>{tooltip}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
