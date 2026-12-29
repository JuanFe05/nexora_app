import { env } from "@/config/env";
import { createHttpClient, httpClient } from "@/lib/http/http-client";
import { createReportApi } from "../../shared/report-api";
import type { ReportFilters } from "../../shared/types";
import type { OriginalDocument, Reconciliation, ProcessedFile, Regime, TableId } from "../types";

const PATH = "/statistics/administrative/sivigila-json";

export type ExportBody = {
  tabla: TableId;
  formato: "csv" | "xlsx";
  columnas: { id: string; type: "text" }[];
  filas: Record<string, string | number | boolean | null>[];
};

/** Raw JSON body (no multipart). The server processes it and keeps nothing. */
async function procesar(regime: Regime, file: File, signal?: AbortSignal) {
  const [{ authSession }, { tokenStore }] = await Promise.all([
    import("@/features/auth/session/session"),
    import("@/features/auth/session/token-store"),
  ]);
  const client = createHttpClient({
    baseUrl: env.apiBaseUrl,
    getAccessToken: tokenStore.getAccessToken,
    refreshSession: authSession.refresh,
    onForbidden: authSession.onForbidden,
    onActivity: authSession.onActivity,
    onServerActivity: authSession.onServerActivity,
    fetchImpl: (url, init) => {
      const headers = new Headers(init?.headers);
      headers.set("Content-Type", "application/json");
      return globalThis.fetch(url, { ...init, headers, body: file });
    },
  });
  const query = new URLSearchParams({ regimen: regime, nombre: file.name });
  return client.post<ProcessedFile>(`${PATH}/procesar?${query}`, { signal });
}

export const sivigilaJsonApi = {
  ...createReportApi(PATH),
  procesar,
  conciliar: (archivos: { regimen: Regime; nombre: string; documento: OriginalDocument }[], filters: ReportFilters, signal: AbortSignal) => {
    const params = new URLSearchParams({ fecha_inicial: filters.startDate, fecha_final: filters.endDate });
    for (const [key, ids] of [["sedes", filters.sites], ["empresas", filters.companies], ["lineas", filters.productLines]] as const) {
      for (const id of new Set(ids)) params.append(key, String(id));
    }
    return httpClient.post<Reconciliation>(`${PATH}/conciliar?${params}`, { body: { archivos }, signal });
  },
  exportar: (body: ExportBody, signal: AbortSignal) =>
    httpClient.post<Blob>(`${PATH}/exportar`, { body, responseType: "blob", signal }),
  exportarUnido: (secciones: ExportBody[], signal: AbortSignal) =>
    httpClient.post<Blob>(`${PATH}/exportar-unido`, { body: { secciones }, responseType: "blob", signal }),
};
