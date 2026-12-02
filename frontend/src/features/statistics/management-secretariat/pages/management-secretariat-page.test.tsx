// @vitest-environment jsdom
import { assertEmptyResults, assertLoadingResults } from "../../shared/assert-empty-results.test-helper";
import "@testing-library/jest-dom/vitest";
import { ToastProvider } from "@/components/shared/toast/toast-provider";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/http/api-error";
import { httpClient } from "@/lib/http/http-client";
import { uploadSerLaboral } from "@/features/statistics/general-consumption/api/ser-laboral-upload";
import type { SerLaboralReport } from "@/features/statistics/general-consumption/types";
import { downloadBlob } from "@/lib/table-export";
import { managementSecretariatColumns, managementSecretariatExportColumns, managementSecretariatVisibleColumns } from "../columns";
import { managementSecretariatApi } from "../api/management-secretariat-api";
import ManagementSecretariatPage from "./management-secretariat-page";

vi.mock("@/features/auth/components/session-expiry-notice", () => ({ SessionExpiryNotice: () => null }));
vi.mock("@/lib/http/http-client", () => ({
  httpClient: { get: vi.fn(), getWithMeta: vi.fn(), getBlob: vi.fn() },
}));
vi.mock("@/lib/table-export", async (original) => ({ ...await original<typeof import("@/lib/table-export")>(), downloadBlob: vi.fn() }));
vi.mock("@/features/statistics/general-consumption/api/ser-laboral-upload", () => ({
  uploadSerLaboral: vi.fn(),
}));

afterEach(cleanup);
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(httpClient.get).mockResolvedValue([{ id: 11, nombre: "Norte" }]);
  vi.mocked(httpClient.getWithMeta).mockResolvedValue({
    data: [{ sede: "Sede consultada", estdo_pgo_pcnte: "PAGADO", fcha_dcto: "2026-01-02", vlr_factrdo: 1200 }],
    headers: new Headers({ "X-Total-Count": "1" }),
  });
});

const csv = () => new File(["contenido csv"], "ser-laboral.csv", { type: "text/csv" });
const serReport = (): SerLaboralReport => ({
  ser_laboral_id: "opaque-test-token",
  filas: [{ sede: "Sede importada", cnsctvo_dcto: "SL-01" } as SerLaboralReport["filas"][number]],
  total: 1,
  omitidas: 0,
  advertencias: [],
});
function pickDate(label: RegExp, iso: string) {
  const input = screen.getByLabelText(label) as HTMLInputElement & {
    _flatpickr: { setDate(date: string, trigger: boolean, format: string): void };
  };
  act(() => input._flatpickr.setDate(iso, true, "Y-m-d"));
}
async function consultFacturas(user: ReturnType<typeof userEvent.setup>) {
  await waitFor(() => expect(screen.getByRole("button", { name: "Consultar" })).toBeEnabled());
  pickDate(/Fecha inicial/, "2026-01-01");
  pickDate(/Fecha final/, "2026-01-31");
  await user.click(screen.getByRole("button", { name: "Consultar" }));
}

it("starts with only the header and filters, with no tabs or duplicated invoice heading", () => {
  render(<ManagementSecretariatPage />, { wrapper: ToastProvider });

  expect(screen.getByRole("heading", { level: 1, name: "Secretaría Gerencia" })).toBeVisible();
  expect(screen.getByText("Consulta las Facturas Detalladas del sistema y administra la fuente Ser Laboral de forma independiente.")).toBeVisible();
  expect(screen.queryByText("Consulta las facturas detalladas del sistema para Secretaría Gerencia.")).not.toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Facturas Detalladas" })).not.toBeInTheDocument();
  expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
  expect(screen.queryByRole("tab")).not.toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 2, name: "Filtros de consulta" })).toBeVisible();

  const clear = screen.getByRole("button", { name: "Limpiar" });
  const upload = screen.getByRole("button", { name: "Cargar CSV Ser Laboral" });
  const consult = screen.getByRole("button", { name: "Consultar" });
  expect(upload).toBeEnabled();
  expect(upload.className).toBe(consult.className);
  expect(screen.getByRole("heading", { level: 2, name: "Resultados" })).toBeVisible();
  expect(screen.getByText("Selecciona un período y presiona Consultar.")).toBeVisible();
  expect(clear.compareDocumentPosition(upload) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(upload.compareDocumentPosition(consult) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(httpClient.getWithMeta).not.toHaveBeenCalled();
});

it("shows only the Ser Laboral tab after an upload made before any consultation", async () => {
  vi.mocked(uploadSerLaboral).mockResolvedValue(serReport());
  render(<ManagementSecretariatPage />, { wrapper: ToastProvider });

  fireEvent.change(screen.getByLabelText("Archivo CSV Ser Laboral"), { target: { files: [csv()] } });

  expect(await screen.findByRole("tab", { name: /^Ser Laboral/ })).toHaveAttribute("aria-selected", "true");
  expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Ser Laboral1"]);
  expect(await screen.findByText("Sede importada")).toBeVisible();
  expect(screen.getByText("SL-01")).toBeVisible();
  expect(screen.getAllByRole("columnheader").map((header) => header.textContent?.trim())).toEqual(
    managementSecretariatColumns.map(({ label }) => label),
  );
  expect(uploadSerLaboral).toHaveBeenCalledWith(
    expect.any(File),
    expect.any(AbortSignal),
    managementSecretariatApi.serLaboralUploadPath,
  );
  expect(httpClient.getWithMeta).not.toHaveBeenCalled();
});

it("clears a processed Ser Laboral report without a consultation and accepts the same CSV again", async () => {
  const user = userEvent.setup();
  const file = csv();
  vi.mocked(uploadSerLaboral).mockResolvedValue(serReport());
  render(<ManagementSecretariatPage />, { wrapper: ToastProvider });
  const input = screen.getByLabelText<HTMLInputElement>("Archivo CSV Ser Laboral");
  const clear = screen.getByRole("button", { name: "Limpiar" });
  expect(clear).toBeDisabled();

  await user.upload(input, file);
  expect(await screen.findByRole("tab", { name: /^Ser Laboral/ })).toBeVisible();
  expect(screen.getByText("Sede importada")).toBeVisible();
  expect(clear).toBeEnabled();
  await user.click(clear);

  expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
  expect(screen.queryByText("Sede importada")).not.toBeInTheDocument();
  expect(screen.queryByText("Total: 1 · Omitidas: 0")).not.toBeInTheDocument();
  expect(screen.getByText("Selecciona un período y presiona Consultar.")).toBeVisible();
  expect(input).toHaveValue("");
  expect(clear).toBeDisabled();
  expect(httpClient.getWithMeta).not.toHaveBeenCalled();

  await user.upload(input, file);
  expect(await screen.findByText("Sede importada")).toBeVisible();
  expect(uploadSerLaboral).toHaveBeenCalledTimes(2);
});

it("clears both reports after a rejected replacement CSV", async () => {
  const user = userEvent.setup();
  vi.mocked(uploadSerLaboral)
    .mockResolvedValueOnce(serReport())
    .mockRejectedValueOnce(new ApiError(422, "El CSV no contiene las columnas requeridas.", null));
  render(<ManagementSecretariatPage />, { wrapper: ToastProvider });
  const input = screen.getByLabelText("Archivo CSV Ser Laboral");
  await consultFacturas(user);
  expect(await screen.findByText("Sede consultada")).toBeVisible();
  await user.upload(input, csv());
  expect(await screen.findByText("Sede importada")).toBeVisible();
  await user.upload(input, csv());
  expect(await within(screen.getByRole("region", { name: "Notificaciones" })).findByRole("alert")).toHaveTextContent("El CSV no contiene las columnas requeridas.");

  const clear = screen.getByRole("button", { name: "Limpiar" });
  await user.click(clear);

  expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
  expect(screen.queryByText("Sede consultada")).not.toBeInTheDocument();
  expect(screen.queryByText("Sede importada")).not.toBeInTheDocument();
  expect(screen.getByLabelText(/Fecha inicial/)).toHaveValue("");
  expect(screen.getByLabelText(/Fecha final/)).toHaveValue("");
  expect(screen.getByText("Selecciona un período y presiona Consultar.")).toBeVisible();
  expect(clear).toBeDisabled();
});

it("aborts an upload on clear and ignores a late response", async () => {
  const user = userEvent.setup();
  let finishUpload!: (report: SerLaboralReport) => void;
  vi.mocked(uploadSerLaboral).mockReturnValue(new Promise((resolve) => { finishUpload = resolve; }));
  render(<ManagementSecretariatPage />, { wrapper: ToastProvider });
  const input = screen.getByLabelText("Archivo CSV Ser Laboral");
  await user.upload(input, csv());
  expect(screen.getByRole("button", { name: "Cargando CSV…" })).toBeDisabled();
  const [, signal] = vi.mocked(uploadSerLaboral).mock.calls[0];

  const clear = screen.getByRole("button", { name: "Limpiar" });
  expect(clear).toBeEnabled();
  await user.click(clear);
  expect(signal?.aborted).toBe(true);
  expect(screen.getByRole("button", { name: "Cargar CSV Ser Laboral" })).toBeEnabled();
  expect(input).toBeEnabled();
  expect(input).toHaveValue("");
  expect(clear).toBeDisabled();

  await act(async () => finishUpload(serReport()));
  expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
  expect(screen.queryByText("Sede importada")).not.toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.getByText("Selecciona un período y presiona Consultar.")).toBeVisible();
});

it("shows only the Facturas Detalladas tab after a successful consultation without an upload", async () => {
  const user = userEvent.setup();
  render(<ManagementSecretariatPage />, { wrapper: ToastProvider });

  await consultFacturas(user);

  expect(await screen.findByText("Sede consultada")).toBeVisible();
  expect(screen.queryByRole("searchbox", { name: "Buscar en Facturas Detalladas" })).not.toBeInTheDocument();
  expect(new URLSearchParams(vi.mocked(httpClient.getWithMeta).mock.lastCall![0].split("?")[1]).has("buscar")).toBe(false);
  expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Facturas Detalladas1"]);
  expect(screen.getByRole("tab", { name: /^Facturas Detalladas/ })).toHaveAttribute("aria-selected", "true");
  expect(screen.getByRole("heading", { level: 2, name: "Resultados" })).toBeVisible();
});

it.each([
  { scope: /Columnas visibles/, format: "csv", label: "CSV", columnIds: managementSecretariatVisibleColumns },
  { scope: /Todas las columnas/, format: "xlsx", label: "Excel (.xlsx)", columnIds: managementSecretariatExportColumns.map(({ id }) => id) },
])("exports Facturas Detalladas as $format with bare column IDs", async ({ scope, format, label, columnIds }) => {
  const user = userEvent.setup({ pointerEventsCheck: 0 });
  const file = new Blob(["synthetic"]);
  vi.mocked(httpClient.getBlob).mockResolvedValue(file);
  render(<ManagementSecretariatPage />, { wrapper: ToastProvider });
  await consultFacturas(user);
  const exportButton = await screen.findByRole("button", { name: "Exportar" });
  await waitFor(() => expect(exportButton).toBeEnabled());

  await user.click(exportButton);
  fireEvent.click(await screen.findByRole("menuitem", { name: scope }));
  fireEvent.click(await screen.findByRole("menuitem", { name: label }));

  await waitFor(() => expect(downloadBlob).toHaveBeenCalledExactlyOnceWith(file, `secretaria-gerencia-facturas-detalladas_2026-01-01_2026-01-31.${format}`));
  expect(httpClient.getBlob).toHaveBeenCalledTimes(1);
  const [url] = vi.mocked(httpClient.getBlob).mock.calls[0];
  const [path, query] = url.split("?");
  expect(path).toBe("/statistics/administrative/management-secretariat/detailed-invoices/export");
  const params = new URLSearchParams(query);
  expect(params.getAll("formato")).toEqual([format]);
  expect(params.has("buscar")).toBe(false);
  expect(params.getAll("columnas")).toEqual(columnIds);
});

it("keeps the failed Facturas table visible without discarding Ser Laboral", async () => {
  const user = userEvent.setup();
  vi.mocked(uploadSerLaboral).mockResolvedValue(serReport());
  vi.mocked(httpClient.getWithMeta).mockRejectedValue(new ApiError(500, "Fallo de la fuente", null));
  render(<ManagementSecretariatPage />, { wrapper: ToastProvider });
  fireEvent.change(screen.getByLabelText("Archivo CSV Ser Laboral"), { target: { files: [csv()] } });
  expect(await screen.findByText("Sede importada")).toBeVisible();

  await consultFacturas(user);

  expect(await within(screen.getByRole("region", { name: "Notificaciones" })).findByRole("alert")).toHaveTextContent("No se pudo consultar el informe. Intenta de nuevo.");
  expect(screen.getAllByRole("alert")).toHaveLength(1);
  assertEmptyResults("Facturas Detalladas");
  await user.click(screen.getByRole("tab", { name: /^Ser Laboral/ }));
  expect(screen.getByText("Sede importada")).toBeVisible();
});

it("hides Ser Laboral and shows its error when the import is rejected", async () => {
  vi.mocked(uploadSerLaboral).mockRejectedValue(new ApiError(422, "El CSV no contiene las columnas requeridas.", null));
  render(<ManagementSecretariatPage />, { wrapper: ToastProvider });

  fireEvent.change(screen.getByLabelText("Archivo CSV Ser Laboral"), { target: { files: [csv()] } });

  expect(await within(screen.getByRole("region", { name: "Notificaciones" })).findByRole("alert")).toHaveTextContent("El CSV no contiene las columnas requeridas.");
  expect(screen.queryByRole("tab")).not.toBeInTheDocument();
});

it("keeps both results when switching tabs without querying again", async () => {
  const user = userEvent.setup();
  vi.mocked(uploadSerLaboral).mockResolvedValue(serReport());
  render(<ManagementSecretariatPage />, { wrapper: ToastProvider });
  await consultFacturas(user);
  expect(await screen.findByText("Sede consultada")).toBeVisible();
  fireEvent.change(screen.getByLabelText("Archivo CSV Ser Laboral"), { target: { files: [csv()] } });
  expect(await screen.findByText("Sede importada")).toBeVisible();
  const calls = vi.mocked(httpClient.getWithMeta).mock.calls.length;

  await user.click(screen.getByRole("tab", { name: /^Facturas Detalladas/ }));
  expect(screen.getByText("Sede consultada")).toBeVisible();
  await user.click(screen.getByRole("tab", { name: /^Ser Laboral/ }));
  expect(screen.getByText("Sede importada")).toBeVisible();
  expect(vi.mocked(httpClient.getWithMeta).mock.calls.length).toBe(calls);
});

it("shows dynamic source counts and exports only Facturas plus Ser Laboral together", async () => {
  const user = userEvent.setup({ pointerEventsCheck: 0 });
  vi.mocked(httpClient.getWithMeta).mockResolvedValue({
    data: [{ sede: "Sede consultada" }],
    headers: new Headers({ "X-Total-Count": "3" }),
  });
  vi.mocked(uploadSerLaboral).mockResolvedValue({ ...serReport(), total: 2 });
  const file = new Blob(["unified"]);
  vi.mocked(httpClient.getBlob).mockResolvedValue(file);
  render(<ManagementSecretariatPage />, { wrapper: ToastProvider });

  await consultFacturas(user);
  const unifiedButton = await screen.findByRole("button", { name: "Exportar datos unidos" });
  expect(unifiedButton).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Archivo CSV Ser Laboral"), { target: { files: [csv()] } });

  await screen.findByRole("tab", { name: /Ser Laboral2/ });
  const readyUnifiedButton = screen.getByRole("button", { name: "Exportar datos unidos" });
  await waitFor(() => expect(readyUnifiedButton).toBeEnabled());
  expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
    "Facturas Detalladas3",
    "Ser Laboral2",
  ]);
  expect(screen.queryByRole("tab", { name: "Análisis" })).not.toBeInTheDocument();
  expect(screen.queryByRole("tab", { name: "Admisiones" })).not.toBeInTheDocument();
  expect(screen.getByText("Incluye Facturas Detalladas + Ser Laboral en un solo archivo.")).toBeVisible();

  await user.click(readyUnifiedButton);
  fireEvent.click(await screen.findByRole("menuitem", { name: /Todas las columnas/ }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "CSV" }));
  await waitFor(() => expect(downloadBlob).toHaveBeenCalledWith(
    file,
    "secretaria-gerencia-unificado_2026-01-01_2026-01-31.csv",
  ));

  const [url] = vi.mocked(httpClient.getBlob).mock.calls[0];
  const [path, query] = url.split("?");
  const params = new URLSearchParams(query);
  expect(path).toBe("/statistics/administrative/management-secretariat/detailed-invoices/export/unified");
  expect(params.get("ser_laboral_id")).toBe("opaque-test-token");
  expect(params.get("formato")).toBe("csv");
  expect(params.has("tablas")).toBe(false);
  expect(params.getAll("columnas")).toHaveLength(30);
  expect(params.getAll("columnas")).not.toContain("rslcn");
  expect(params.getAll("columnas")).toContain("nmro_dcto");
});

it("toasts the export expiry once and accepts a replacement CSV", async () => {
  const user = userEvent.setup({ pointerEventsCheck: 0 });
  const expired = "El archivo de Ser Laboral expiró; cárgalo de nuevo.";
  vi.mocked(uploadSerLaboral)
    .mockResolvedValueOnce(serReport())
    .mockResolvedValueOnce({ ...serReport(), ser_laboral_id: "replacement-token", total: 2 });
  vi.mocked(httpClient.getBlob).mockRejectedValueOnce(new ApiError(410, expired, null));
  render(<ManagementSecretariatPage />, { wrapper: ToastProvider });
  await consultFacturas(user);
  const input = screen.getByLabelText("Archivo CSV Ser Laboral");
  fireEvent.change(input, { target: { files: [csv()] } });
  await screen.findByRole("tab", { name: /Ser Laboral.*1/ });
  const button = screen.getByRole("button", { name: "Exportar datos unidos" });
  await waitFor(() => expect(button).toBeEnabled());

  await user.click(button);
  fireEvent.click(await screen.findByRole("menuitem", { name: /Todas las columnas/ }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "CSV" }));
  expect(await within(screen.getByRole("region", { name: "Notificaciones" })).findByRole("alert")).toHaveTextContent(expired);
  expect(screen.getAllByText(expired)).toHaveLength(1);

  fireEvent.change(input, { target: { files: [csv()] } });
  expect(await screen.findByRole("tab", { name: /Ser Laboral.*2/ })).toBeVisible();
  expect(screen.getByRole("button", { name: "Exportar datos unidos" })).toBeEnabled();
});

it("keeps a replacement Ser Laboral upload when an earlier export expires", async () => {
  const user = userEvent.setup({ pointerEventsCheck: 0 });
  vi.mocked(uploadSerLaboral)
    .mockResolvedValueOnce(serReport())
    .mockResolvedValueOnce({ ...serReport(), ser_laboral_id: "replacement-token", total: 2 });
  let expireExport!: () => void;
  vi.mocked(httpClient.getBlob).mockReturnValueOnce(new Promise<Blob>((_, reject) => {
    expireExport = () => reject(new ApiError(410, "El archivo de Ser Laboral expiró; cárgalo de nuevo.", null));
  }));
  render(<ManagementSecretariatPage />, { wrapper: ToastProvider });
  await consultFacturas(user);
  const input = screen.getByLabelText("Archivo CSV Ser Laboral");
  fireEvent.change(input, { target: { files: [csv()] } });
  await screen.findByRole("tab", { name: /Ser Laboral.*1/ });
  const exportButton = screen.getByRole("button", { name: "Exportar datos unidos" });
  await waitFor(() => expect(exportButton).toBeEnabled());

  await user.click(exportButton);
  fireEvent.click(await screen.findByRole("menuitem", { name: /Todas las columnas/ }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "CSV" }));
  await waitFor(() => expect(httpClient.getBlob).toHaveBeenCalledTimes(1));
  fireEvent.change(input, { target: { files: [csv()] } });
  await screen.findByRole("tab", { name: /Ser Laboral.*2/ });

  await act(async () => expireExport());

  expect(screen.getByRole("tab", { name: /Ser Laboral.*2/ })).toBeVisible();
  expect(screen.getByRole("button", { name: "Exportar datos unidos" })).toBeEnabled();
});

it("keeps the results table when Facturas returns no rows", async () => {
  vi.mocked(httpClient.getWithMeta).mockResolvedValue({ data: [], headers: new Headers() });
  const user = userEvent.setup();
  render(<ManagementSecretariatPage />, { wrapper: ToastProvider });
  await consultFacturas(user);
  await screen.findByRole("tab", { name: /^Facturas Detalladas/ });
  await waitFor(() => expect(screen.getByRole("table", { name: "Facturas Detalladas" })).toHaveAttribute("aria-busy", "false"));
  assertEmptyResults("Facturas Detalladas");
});

it("keeps the Facturas table and both loading indicators visible during consultation", async () => {
  vi.mocked(httpClient.getWithMeta).mockReturnValueOnce(new Promise(() => {}));
  const user = userEvent.setup();
  render(<ManagementSecretariatPage />, { wrapper: ToastProvider });
  await consultFacturas(user);
  assertLoadingResults("Facturas Detalladas");
});

it("keeps the query indicators visible when switching to imported Ser Laboral", async () => {
  vi.mocked(httpClient.getWithMeta).mockReturnValueOnce(new Promise(() => {}));
  vi.mocked(uploadSerLaboral).mockResolvedValue(serReport());
  const user = userEvent.setup();
  render(<ManagementSecretariatPage />, { wrapper: ToastProvider });
  fireEvent.change(screen.getByLabelText("Archivo CSV Ser Laboral"), { target: { files: [csv()] } });
  await screen.findByText("Sede importada");
  await consultFacturas(user);
  await user.click(screen.getByRole("tab", { name: /^Ser Laboral/ }));
  const panel = within(screen.getByRole("tabpanel"));
  expect(panel.getByText("Consultando registros…")).toBeVisible();
  const table = panel.getByRole("table", { name: "Ser Laboral" });
  expect(within(table).getByText("Cargando registros…")).toBeVisible();
  expect(panel.getByRole("navigation", { name: "Paginación" })).toBeVisible();
});
