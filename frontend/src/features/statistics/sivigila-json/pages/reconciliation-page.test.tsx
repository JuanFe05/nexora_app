// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { sivigilaJsonApi } from "../api/sivigila-json-api";
import SivigilaJsonPage from "./sivigila-json-page";

const { original, download } = vi.hoisted(() => ({ original: { numFactura: "01", usuarios: [{ servicios: { consultas: [{ codPrestador: "old", keep: true }], procedimientos: [{ codPrestador: "unchanged" }] } }] }, download: vi.fn() }));
vi.mock("@/lib/table-export", async importOriginal => ({ ...await importOriginal<object>(), downloadBlob: download }));
vi.mock("@/components/shared/date-field", () => ({ DateField: ({ label, value, onChange, error }: { label: string; value: string; onChange: (value: string) => void; error?: string }) => <label>{label}<input aria-label={label} value={value} onChange={e => onChange(e.target.value)} /><span>{error}</span></label> }));
vi.mock("../api/sivigila-json-api", () => ({ sivigilaJsonApi: { fetchSites: vi.fn().mockResolvedValue([]), fetchCompanies: vi.fn().mockResolvedValue([]), fetchProductLines: vi.fn().mockResolvedValue([]), conciliar: vi.fn() } }));
vi.mock("../components/import-dialog", () => ({ ImportDialog: ({ onImported, onClose }: { onImported: (...args: unknown[]) => void; onClose: () => void }) => <button onClick={() => { const table = { columns: [{ id: "codPrestador", label: "codPrestador", type: "text" }], rows: [{ codPrestador: "old" }] }; onImported("subsidiado", { regimen: "subsidiado", nombre: "a.json", tablas: { consultas: table, procedimientos: table, usuarios: table, transaccion: table } }, "digest", original); onClose(); }}>Import mock</button> }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
async function dates() {
  fireEvent.change(screen.getByLabelText("Fecha inicial"), { target: { value: "2025-03-01" } });
  fireEvent.change(screen.getByLabelText("Fecha final"), { target: { value: "2025-03-31" } });
  await waitFor(() => expect(screen.getByRole("button", { name: "Consultar" })).toBeEnabled());
}
it("keeps Consultar disabled until files are imported and both dates are chosen", async () => {
  render(<SivigilaJsonPage />);
  expect(screen.getByRole("button", { name: "Consultar" })).toBeDisabled();
  for (const text of ["Sede", "Empresa", "Línea de Producto"]) expect(screen.getByText(text)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Importar archivos" }));
  fireEvent.click(screen.getByRole("button", { name: "Import mock" }));
  expect(screen.getByRole("button", { name: "Consultar" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Fecha inicial"), { target: { value: "2025-04-01" } });
  expect(screen.getByRole("button", { name: "Consultar" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Fecha final"), { target: { value: "2025-03-31" } });
  await waitFor(() => expect(screen.getByRole("button", { name: "Consultar" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Consultar" }));
  expect(screen.getByText("La fecha inicial no puede ser posterior a la fecha final.")).toBeVisible();
  expect(sivigilaJsonApi.conciliar).not.toHaveBeenCalled();
});
it("posts originals, renders summary/detail and patched tabs, downloads and retries idempotently", async () => {
  const report = { resumen: { total_importados: 1, encontrados: 1, actualizados: 1, sin_coincidencia: 0, ambiguos: 0, sedes_no_configuradas: 0 }, detalle: [{ regimen: "subsidiado", archivo: "a.json", usuario_indice: 0, tipo: "consultas", servicio_indice: 0, fila: 0, cups_id_dia_mes: "key", cups: "890", documento: "01", dia: "05", mes: "MARZO", estado: "actualizado", sede: "FLORIDA", cod_prestador_anterior: "old", cod_prestador_nuevo: "new" }] };
  vi.mocked(sivigilaJsonApi.conciliar).mockResolvedValue(report as Awaited<ReturnType<typeof sivigilaJsonApi.conciliar>>);
  const snapshot = JSON.stringify(original);
  render(<SivigilaJsonPage />);
  fireEvent.click(screen.getByRole("button", { name: "Importar archivos" }));
  fireEvent.click(screen.getByRole("button", { name: "Import mock" }));
  await dates();
  fireEvent.click(screen.getByRole("button", { name: "Consultar" }));
  await screen.findByRole("button", { name: "Descargar archivos JSON" });
  expect(sivigilaJsonApi.conciliar).toHaveBeenCalledWith([{ regimen: "subsidiado", nombre: "a.json", documento: original }], { startDate: "2025-03-01", endDate: "2025-03-31", sites: [], companies: [], productLines: [] }, expect.any(AbortSignal));
  expect(screen.queryByText("Detalle de conciliación")).not.toBeInTheDocument();
  for (const label of ["Total de registros importados", "Encontrados en Facturas Detalladas", "codPrestador actualizado", "Sin coincidencia", "Coincidencias ambiguas", "Sedes no configuradas"]) expect(screen.queryByText(label)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("tab", { name: "Consultas" }));
  expect(screen.getAllByText("new").length).toBeGreaterThanOrEqual(1);
  fireEvent.click(screen.getByRole("button", { name: "Descargar archivos JSON" }));
  expect(download).toHaveBeenCalledWith(expect.any(Blob), "archivos-json.zip"); expect(JSON.stringify(original)).toBe(snapshot);
  fireEvent.click(screen.getByRole("button", { name: "Consultar" }));
  await screen.findByRole("button", { name: "Descargar archivos JSON" });
  expect(sivigilaJsonApi.conciliar).toHaveBeenCalledTimes(2);
  vi.mocked(sivigilaJsonApi.conciliar).mockRejectedValueOnce(new Error("failure"));
  fireEvent.click(screen.getByRole("button", { name: "Consultar" }));
  fireEvent.click(await screen.findByRole("button", { name: "Reintentar" }));
  await screen.findByRole("button", { name: "Descargar archivos JSON" });
  expect(JSON.stringify(original)).toBe(snapshot);
  fireEvent.click(screen.getByRole("button", { name: "Limpiar" }));
  expect(screen.queryByRole("button", { name: "Descargar archivos JSON" })).not.toBeInTheDocument();
  expect(screen.getByLabelText("Fecha inicial")).toHaveValue("");
  expect(screen.queryByLabelText("Indicadores")).not.toBeInTheDocument();
  expect(screen.queryByText("Archivos de importación")).not.toBeInTheDocument();
  expect(screen.queryByText("Sin archivo importado", { exact: false })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Consultar" })).toBeDisabled();
  expect(screen.getByRole("heading", { name: "Resultados" })).toBeVisible();
  expect(screen.queryByRole("table", { name: "Consultas" })).not.toBeInTheDocument();
});
