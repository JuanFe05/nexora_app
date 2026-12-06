import { Tooltip as BaseTooltip } from "@base-ui/react/tooltip";
import { cn } from "@/utils";
export const TooltipProvider = BaseTooltip.Provider;
export const Tooltip = BaseTooltip.Root;
export const TooltipTrigger = BaseTooltip.Trigger;
export function TooltipContent({ className, ...props }: BaseTooltip.Popup.Props) {
 return <BaseTooltip.Portal><BaseTooltip.Positioner sideOffset={6} className="z-110"><BaseTooltip.Popup role="tooltip" data-slot="tooltip-content" className={cn("rounded-lg bg-gray-900 px-3 py-2 text-xs text-white shadow-theme-lg dark:bg-gray-100 dark:text-gray-900", className)} {...props} /></BaseTooltip.Positioner></BaseTooltip.Portal>;
}
