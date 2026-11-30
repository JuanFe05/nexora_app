import { httpClient } from "@/lib/http/http-client";
import type { ExportColumn, ExportFormat } from "@/lib/table-export";
import type { ReportFilters } from "../../shared/types";
import { createReportApi } from "../../shared/report-api";
import type { ManagementSecretariatRow } from "../columns";

const reportPath = "/statistics/administrative/management-secretariat/detailed-invoices";
const serLaboralUploadPath = `${reportPath}/ser-laboral`;

const reportApi = createReportApi<ManagementSecretariatRow>(
  reportPath,
  { searchParam: "buscar", exportColumnFormat: "id" },
);

export const managementSecretariatApi = {
  ...reportApi,
  serLaboralUploadPath,
  downloadUnified(
    filters: ReportFilters,
    columns: readonly ExportColumn[],
    format: ExportFormat,
    signal: AbortSignal,
    serLaboralId: string,
    search = "",
  ): Promise<Blob> {
    const params = new URLSearchParams({
      fecha_inicial: filters.startDate,
      fecha_final: filters.endDate,
      formato: format,
      ser_laboral_id: serLaboralId,
    });
    filters.sites.forEach((id) => params.append("sedes", String(id)));
    filters.companies.forEach((id) => params.append("empresas", String(id)));
    filters.productLines.forEach((id) => params.append("lineas", String(id)));
    const normalizedSearch = search.trim();
    if (normalizedSearch) params.set("buscar", normalizedSearch);
    columns.forEach(({ id }) => params.append("columnas", id));
    return httpClient.getBlob(`${reportPath}/export/unified?${params}`, { signal });
  },
};
