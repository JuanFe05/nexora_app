import { Switch as SwitchPrimitive } from "@base-ui/react/switch";
import { cn } from "@/utils";

export function Switch({ className, ...props }: Omit<SwitchPrimitive.Root.Props, "className"> & { className?: string }) {
  return <SwitchPrimitive.Root {...props} className={cn("inline-flex h-6 w-11 shrink-0 items-center rounded-full bg-gray-300 p-0.5 outline-none transition-colors data-checked:bg-brand-500 focus-visible:ring-3 focus-visible:ring-brand-500/20 disabled:opacity-50 dark:bg-gray-700", className)}>
    <SwitchPrimitive.Thumb className="size-5 rounded-full bg-white shadow-theme-xs transition-transform data-checked:translate-x-5" />
  </SwitchPrimitive.Root>;
}
