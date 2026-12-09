// Single visual standard for every NEXORA table (adapted from TailAdmin Free, MIT, src/components/ui/table.tsx).
// Row height, typography, padding, alignment and borders live here and nowhere else: tables never
// restyle these; they only add alignment/width utilities (e.g. `text-end tabular-nums`) per column.
import type { ComponentProps } from "react";
import { cn } from "@/utils";

const HEAD_CELL = "h-11 px-5 py-3 text-start align-middle text-xs font-medium whitespace-nowrap text-gray-500 sm:px-6 dark:text-gray-400";
const BODY_CELL = "h-12 px-5 py-3 text-start align-middle text-sm text-gray-700 sm:px-6 dark:text-gray-300";

/** Scrollable bordered frame for tables that are not inside a DataTable card. */
function TableContainer({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("custom-scrollbar max-w-full overflow-x-auto rounded-lg border border-gray-200 dark:border-gray-800", className)} {...props} />;
}
function Table({ className, ...props }: ComponentProps<"table">) {
  return <table className={cn("min-w-full text-sm", className)} {...props} />;
}
function TableHeader({ className, ...props }: ComponentProps<"thead">) {
  return <thead className={cn("border-y border-gray-100 dark:border-gray-800", className)} {...props} />;
}
function TableBody({ className, ...props }: ComponentProps<"tbody">) {
  return <tbody className={cn("divide-y divide-gray-100 dark:divide-gray-800", className)} {...props} />;
}
function TableRow(props: ComponentProps<"tr">) {
  return <tr {...props} />;
}
function TableCell({ isHeader = false, rowHeader = false, className, ...props }: ComponentProps<"td"> & { isHeader?: boolean; rowHeader?: boolean }) {
  if (isHeader) return <th scope="col" className={cn(HEAD_CELL, className)} {...props} />;
  if (rowHeader) return <th scope="row" className={cn(BODY_CELL, "font-medium", className)} {...props} />;
  return <td className={cn(BODY_CELL, className)} {...props} />;
}
export { Table, TableBody, TableCell, TableContainer, TableHeader, TableRow };
