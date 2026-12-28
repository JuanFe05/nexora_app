/** Width class from the longest value (or header) of a column, so narrow columns don't squeeze dates or codes. */
export function columnWidthClass(header: string, values: readonly unknown[]): string {
  let longest = header.length;
  for (const value of values) {
    if (value == null) continue;
    const text = typeof value === "string" ? value : typeof value === "number" || typeof value === "boolean" ? String(value) : JSON.stringify(value);
    const length = text.length;
    if (length > longest) longest = length;
  }
  if (longest <= 8) return "min-w-[6rem]";
  if (longest <= 14) return "min-w-[9rem]";
  if (longest <= 22) return "min-w-[12rem]";
  return "min-w-[16rem]";
}
