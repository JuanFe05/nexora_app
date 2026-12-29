import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { BoxIcon } from "@/icons/box";

/** Standalone empty state shared by every page: same Card, icon tile and typography as the table empty state. */
export function EmptyCard({ title, description }: { title: ReactNode; description?: ReactNode }) {
  return <Card>
    <div className="flex flex-col items-center justify-center py-12 text-center text-gray-500 dark:text-gray-400">
      <div className="mb-3 flex size-12 items-center justify-center rounded-full bg-gray-100 dark:bg-gray-800"><BoxIcon aria-hidden="true" className="size-6 text-gray-800 dark:text-white/90" /></div>
      <h3 className="text-base font-semibold text-gray-800 dark:text-white/90">{title}</h3>
      {description && <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">{description}</p>}
    </div>
  </Card>;
}
