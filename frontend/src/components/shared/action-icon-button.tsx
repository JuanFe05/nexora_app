import type { ComponentProps, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/utils";

/** Every table action shares geometry, motion and focus; tones change only colors. */
export const ACTION_ICON_INTERACTION_CLASSES =
  "inline-flex size-9 shrink-0 items-center justify-center rounded-lg outline-none transition-all duration-200 ease-in-out hover:scale-105 focus-visible:ring-3 focus-visible:ring-brand-500/30 disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-5 [&_svg]:shrink-0 [&_svg]:pointer-events-none";

const NORMAL_COLORS = "text-gray-500 hover:bg-brand-50 hover:text-brand-500 dark:text-gray-400 dark:hover:bg-brand-500/15 dark:hover:text-brand-400";
const TONES = {
  default: NORMAL_COLORS,
  security: NORMAL_COLORS,
  danger: "text-red-500 hover:bg-red-50 hover:text-red-600 dark:text-red-400 dark:hover:bg-red-500/10 dark:hover:text-red-300",
  success: "text-green-500 hover:bg-green-50 hover:text-green-600 dark:text-green-400 dark:hover:bg-green-500/10 dark:hover:text-green-300",
} as const;

export type ActionIconButtonProps = Omit<ComponentProps<"button">, "aria-label" | "children"> & {
  label: string;
  tooltip?: ReactNode;
  icon?: LucideIcon;
  children?: ReactNode;
  tone?: keyof typeof TONES;
};

export function ActionIconButton({ label, tooltip, icon: Icon, children, tone = "default", className, ...props }: ActionIconButtonProps) {
  // There is no application-level TooltipProvider; keep the fallback local.
  return <TooltipProvider><Tooltip>
    <TooltipTrigger render={<button type="button" {...props} aria-label={label} className={cn(ACTION_ICON_INTERACTION_CLASSES, TONES[tone], className)}>{Icon ? <Icon aria-hidden="true" className="size-5" /> : children}</button>} />
    <TooltipContent>{tooltip ?? label}</TooltipContent>
  </Tooltip></TooltipProvider>;
}
