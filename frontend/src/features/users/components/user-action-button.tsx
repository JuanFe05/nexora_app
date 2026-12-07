import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/utils";

/** Single source of truth for the interaction of every user row action (same motion, size and focus). */
export const USER_ACTION_INTERACTION_CLASSES =
  "size-10 min-h-9 min-w-9 rounded-lg border border-gray-200 bg-gray-50 dark:border-gray-800 dark:bg-white/[0.03] transition-all duration-200 ease-in-out hover:scale-105 focus-visible:ring-3 focus-visible:ring-brand-500/30 [&_svg]:size-5";

const TONES = {
  default: "text-gray-500 hover:bg-brand-50 hover:text-brand-600 hover:border-brand-200 dark:text-gray-400 dark:hover:bg-brand-500/10 dark:hover:text-brand-400 dark:hover:border-brand-800",
  danger: "text-error-500 hover:bg-error-50 hover:text-error-600 hover:border-error-200 dark:text-error-400 dark:hover:bg-error-500/10 dark:hover:text-error-300 dark:hover:border-error-800",
} as const;

type UserActionButtonProps = {
  label: string;
  tooltip: string;
  children: ReactNode;
  onClick: () => void;
  tone?: keyof typeof TONES;
};

/** Icon-only row action with tooltip. Only the color tone differs between variants. */
export function UserActionButton({ label, tooltip, children, onClick, tone = "default" }: UserActionButtonProps) {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger render={<Button type="button" variant="outline" size="icon" aria-label={label} onClick={onClick} className={cn(USER_ACTION_INTERACTION_CLASSES, TONES[tone])}>{children}</Button>} />
        <TooltipContent>{tooltip}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
