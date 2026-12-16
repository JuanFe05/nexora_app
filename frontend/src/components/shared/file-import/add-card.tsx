import { useId, type ReactNode } from "react";
import { Plus } from "lucide-react";
import { cn } from "@/utils";

export type FileImportAddCardProps = {
  title: string;
  description: ReactNode;
  onClick: () => void;
  disabled?: boolean;
};

/** Action tile that lives in the same grid as the document cards (same box, same alignment). */
export function FileImportAddCard({ title, description, onClick, disabled = false }: FileImportAddCardProps) {
  const descriptionId = useId();
  return (
    <button
      type="button"
      aria-label={title}
      aria-describedby={descriptionId}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex min-h-64 min-w-0 flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed p-4 text-center transition-colors sm:p-5",
        "border-gray-300 bg-gray-50/50 text-gray-600 hover:border-brand-400 hover:bg-brand-50/50 dark:border-gray-700 dark:bg-gray-800/20 dark:text-gray-300 dark:hover:bg-brand-500/5",
        "focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand-500/20 disabled:cursor-not-allowed disabled:opacity-60",
      )}
    >
      <span aria-hidden="true" className="flex size-10 items-center justify-center rounded-xl bg-brand-50 text-brand-500 dark:bg-brand-500/10 dark:text-brand-400"><Plus className="size-5" /></span>
      <span className="text-sm font-semibold text-gray-800 dark:text-white/90">{title}</span>
      <span id={descriptionId} className="text-xs text-gray-500 dark:text-gray-400">{description}</span>
    </button>
  );
}
