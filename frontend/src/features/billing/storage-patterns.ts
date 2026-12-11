/** Client-side mirror of the backend folder-pattern policy, used for instant feedback and previews. */
export type RecordKind = "admision" | "transaccion";

export const COMPANY_VAR = "{EMPRESA}";
export const RECORD_VAR: Record<RecordKind, string> = { admision: "{NUMERO_ADMISION}", transaccion: "{NUMERO_TRANSACCION}" };
export const SAMPLE: Record<RecordKind, { company: string; record: string; files: string[] }> = {
  admision: { company: "EMPRESA_A", record: "ADM-75006", files: ["HEV.pdf", "PDX.pdf", "CRC.pdf"] },
  transaccion: { company: "EMPRESA_A", record: "TRA-001", files: ["Soporte_01.pdf", "Soporte_02.pdf"] },
};
// oxlint-disable-next-line no-control-regex
const UNSAFE = /[\x00-\x1f<>:"/\\|?*]/;
const TOKEN = /\{[^{}]*\}/g;

export const patternSegments = (pattern: string) => pattern.replace(/\\/g, "/").split("/").map((part) => part.trim()).filter(Boolean);

/** User-facing error for the pattern, or null when valid. Same rules as the backend. */
export function patternError(kind: RecordKind, folder: string, pattern: string): string | null {
  const recordVar = RECORD_VAR[kind];
  const name = folder.trim();
  if (!name || /[{}]/.test(name) || UNSAFE.test(name) || name !== name.replace(/^[ .]+|[ .]+$/g, "") || name.length > 120) return "El nombre de la carpeta no es válido.";
  const text = pattern.trim();
  if (text.length > 300 || text.startsWith("/") || text.startsWith("\\")) return "El patrón no es válido ni puede ser una ruta absoluta.";
  const segments = patternSegments(text);
  if (!segments.length || segments.length > 8) return "El patrón debe tener entre 1 y 8 carpetas.";
  const found: string[] = [];
  for (const segment of segments) {
    if (segment === "." || segment === "..") return "El patrón contiene segmentos no permitidos.";
    const tokens = segment.match(TOKEN) ?? [];
    found.push(...tokens);
    if (tokens.some((token) => token !== COMPANY_VAR && token !== recordVar)) return "El patrón contiene una variable no permitida.";
    const literal = segment.replace(TOKEN, "");
    if (literal && (UNSAFE.test(literal) || /[{}]/.test(literal))) return "El patrón contiene caracteres no válidos.";
  }
  if (!found.includes(COMPANY_VAR) || !found.includes(recordVar)) return `El patrón debe conservar ${COMPANY_VAR} y ${recordVar}.`;
  if (!segments.includes(name)) return `El patrón debe incluir la carpeta «${name}».`;
  return null;
}

/** Replaces the previous folder-name segment of the pattern when the folder name is edited (keystroke-safe). */
export function renamePatternFolder(pattern: string, previous: string, next: string): string {
  const parts = pattern.replace(/\\/g, "/").split("/");
  const trailing = parts.length > 1 && parts[parts.length - 1] === "";
  const body = trailing ? parts.slice(0, -1) : parts;
  const index = body.indexOf(previous);
  if (index < 0) return pattern;
  body[index] = next;
  return body.join("/") + (trailing ? "/" : "");
}

/** Folder segments of the sample record (illustrative values; production uses real data). */
export function previewSegments(kind: RecordKind, pattern: string): string[] {
  const sample = SAMPLE[kind];
  return patternSegments(pattern).map((segment) => segment.replaceAll(COMPANY_VAR, sample.company).replaceAll(RECORD_VAR[kind], sample.record));
}

/** Text tree of the pattern under the root, e.g. RUTA_BASE/ └── EMPRESA_A/ └── Admisiones/ … */
export function previewTree(kind: RecordKind, pattern: string, root: string): string {
  const lines = [`${root.trim() || "RUTA_BASE"}/`];
  const segments = previewSegments(kind, pattern);
  segments.forEach((segment, index) => lines.push(`${"    ".repeat(index)}└── ${segment}/`));
  SAMPLE[kind].files.forEach((file, index, all) => lines.push(`${"    ".repeat(segments.length)}${index === all.length - 1 ? "└──" : "├──"} ${file}`));
  return lines.join("\n");
}
