import type { OriginalDocument, ProcessedFile, ReconciliationDetail, Regime } from "./types";

/** Updated rows take the site code; every other row must leave codPrestador empty. */
const providerCode = (detail: ReconciliationDetail) => detail.estado === "actualizado" ? detail.cod_prestador_nuevo ?? "" : "";

export function patchDocument(original: OriginalDocument, regime: Regime, details: ReconciliationDetail[]): OriginalDocument {
  const result = structuredClone(original);
  const users = result.usuarios as { servicios: Record<string, Record<string, unknown>[]> }[];
  for (const detail of details) {
    if (detail.regimen === regime) {
      users[detail.usuario_indice].servicios[detail.tipo][detail.servicio_indice].codPrestador = providerCode(detail);
    }
  }
  return result;
}

export function patchTables(files: Partial<Record<Regime, ProcessedFile>>, details: ReconciliationDetail[]) {
  const result = structuredClone(files);
  for (const regime of ["subsidiado", "contributivo"] as const) {
    const file = result[regime];
    if (!file) continue;
    for (const tipo of ["consultas", "procedimientos"] as const) {
      const table = file.tablas[tipo];
      if (!table.columns.some(c => c.id === "codPrestador")) table.columns.push({ id: "codPrestador", label: "codPrestador", type: "text" });
      for (const detail of details) {
        if (detail.regimen === regime && detail.tipo === tipo && table.rows[detail.fila]) {
          table.rows[detail.fila].codPrestador = providerCode(detail);
        }
      }
    }
  }
  return result;
}

/** Fields that stay out of the downloaded consultas and procedimientos. */
const IGNORED_SERVICE_KEYS = ["numFactura", "usuario_consecutivo", "usuario_tipoDocumentoIdentificacion",
  "numDocumentoUsuario", "numDocumentoIdObligado", "diaAtencion", "mesAtencion", "tipoRegimen", "CUPS_ID_DIA_MES"] as const;
/** Short site names used in download file names, keyed by codPrestador. */
const SITE_NAMES: Record<string, string> = { "762750239501": "FLORIDA", "762750239506": "SEDE 3", "194550801701": "MIRANDA", "192120801702": "CORINTO" };
const SERVICE_TABLES = ["consultas", "procedimientos"] as const;
/** Replaces an empty codDiagnosticoPrincipal; the backend applies the same value to the imported tables. */
const DEFAULT_DIAGNOSIS = "Z000";

export type ProviderDownload = { label: string; document: OriginalDocument };

/** One document per codPrestador: keeps only the services of that code and drops the ignored fields. */
export function splitDocumentByProvider(original: OriginalDocument, regime: Regime, details: ReconciliationDetail[]): ProviderDownload[] {
  const patched = patchDocument(original, regime, details);
  const users = patched.usuarios as { servicios?: Record<string, Record<string, unknown>[]> }[];
  const codes = [...new Set(users.flatMap(user => SERVICE_TABLES.flatMap(table => (user.servicios?.[table] ?? []).map(item => String(item.codPrestador ?? "")))))];
  return codes.map(code => {
    const document = structuredClone(patched);
    const kept = (document.usuarios as { consecutivo?: number; servicios?: Record<string, Record<string, unknown>[]> }[]).flatMap(user => {
      let found = false;
      for (const table of SERVICE_TABLES) {
        const items = user.servicios?.[table];
        if (!items) continue;
        const matching = items.filter(item => String(item.codPrestador ?? "") === code);
        if (matching.length === 0) { delete user.servicios![table]; continue; }
        found = true;
        user.servicios![table] = matching.map((item, position) => {
          const copy = { ...item };
          for (const field of IGNORED_SERVICE_KEYS) delete copy[field];
          if (!String(copy.codDiagnosticoPrincipal ?? "").trim()) copy.codDiagnosticoPrincipal = DEFAULT_DIAGNOSIS;
          // consecutivo of each service restarts at 1 per user and type, with no gaps after filtering.
          if ("consecutivo" in copy) copy.consecutivo = position + 1;
          return copy;
        });
      }
      return found ? [user] : [];
    });
    // consecutivo restarts at 1 in every file and follows the final order of usuarios.
    kept.forEach((user, index) => { user.consecutivo = index + 1; });
    document.usuarios = kept;
    return { label: code ? SITE_NAMES[code] ?? code : "SIN COINCIDENCIA", document };
  });
}

/** Standard UTF-8 JSON (no BOM, RFC 8259) with CRLF line endings, 4-space indent and no trailing newline. */
export function readableJson(document: OriginalDocument): string {
  return JSON.stringify(document, null, 4).replace(/\n/g, "\r\n");
}
