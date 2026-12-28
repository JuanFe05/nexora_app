// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { ToastProvider } from "@/components/shared/toast/toast-provider";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/http/api-error";
import { sivigilaJsonApi } from "../api/sivigila-json-api";
import type { ImportedFile, ProcessedData } from "../types";
import SivigilaJsonPage from "./sivigila-json-page";

vi.mock("../api/sivigila-json-api", () => ({ sivigilaJsonApi: { fetchStatus: vi.fn(), fetchData: vi.fn(), clear: vi.fn(), download: vi.fn(), upload: vi.fn() } }));

const imported = (nombre: string): ImportedFile => ({ nombre, tamano: 2048, num_documento_id_obligado: "900", num_factura: "SF1", total_usuarios: 3, importado_en: "2026-01-01T10:00:00Z", expira_en: "2999-01-01T00:00:00Z" });
const file = (name: string, content = '{"numDocumentoIdObligado":"900","numFactura":"SF1","usuarios":[{}]}') => new File([content], name);
const select = (label: string, value: File) => fireEvent.change(screen.getByLabelText(label), { target: { files: [value] } });
const card = (name: string) => within(screen.getByRole("region", { name }));
const submit = () => within(screen.getByRole("dialog")).getByRole("button", { name: "Importar archivos" });
const tables = (code = "BOTH"): ProcessedData => ({ ...Object.fromEntries(["transaccion", "usuarios", "consultas", "procedimientos"].map((id) => [id, { columns: [{ id: "codigo", label: "codigo", type: "text" }], rows: [{ codigo: code }] }])), totales: { transaccion: 2, usuarios: 404, consultas: 457, procedimientos: 1222 }, archivos: { subsidiado: imported("sub.json"), contributivo: imported("con.json") }, regimenes: { subsidiado: 800, contributivo: 1285 } } as ProcessedData);

async function open() {
  render(<SivigilaJsonPage />, { wrapper: ToastProvider });
  const trigger = await screen.findByRole("button", { name: "Importar archivos" });
  await waitFor(() => expect(trigger).toBeEnabled());
  fireEvent.click(trigger);
}

afterEach(cleanup);
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(sivigilaJsonApi.fetchData).mockResolvedValue(tables() as never);
  vi.mocked(sivigilaJsonApi.clear).mockResolvedValue(undefined);
  vi.mocked(sivigilaJsonApi.fetchStatus).mockResolvedValue({ subsidiado: null, contributivo: null });
  vi.mocked(sivigilaJsonApi.upload).mockImplementation(async (_regime, value) => imported(value.name));
});

it("shows consolidated tabs without regime tabs or upload cards", async () => {
  render(<SivigilaJsonPage />, { wrapper: ToastProvider });
  expect(screen.getByRole("heading", { name: "Notificación SIVIGILA JSON" })).toBeVisible();
  expect(screen.queryByRole("tab", { name: /Régimen/ })).not.toBeInTheDocument();
  expect(await screen.findByText("No se ha importado ningún archivo.")).toBeVisible();
  expect(screen.queryAllByRole("tab")).toHaveLength(0);
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  expect(screen.queryByText("Transacciones")).not.toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "Régimen Subsidiado" })).not.toBeInTheDocument();
});

it("walks a file through its states, imports one regime and updates the page", async () => {
  vi.mocked(sivigilaJsonApi.fetchStatus).mockResolvedValueOnce({ subsidiado: null, contributivo: null }).mockResolvedValue({ subsidiado: imported("sub.json"), contributivo: null });
  await open();
  expect(card("Régimen Subsidiado").getByText("Sin archivo")).toBeVisible();
  expect(screen.getByLabelText("JSON Régimen Contributivo")).toHaveAttribute("accept", ".json");
  select("JSON Régimen Subsidiado", file("sub.json"));
  expect(card("Régimen Subsidiado").getByText("Validando")).toBeVisible();
  expect(submit()).toBeDisabled();
  expect(await card("Régimen Subsidiado").findByText("Listo para importar")).toBeVisible();
  expect(card("Régimen Subsidiado").getByText("sub.json")).toBeVisible();
  expect(card("Régimen Contributivo").getByText("Sin archivo")).toBeVisible();
  fireEvent.click(submit());
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(sivigilaJsonApi.upload).toHaveBeenCalledTimes(1);
  expect(await screen.findByRole("tab", { name: "Transacción" })).toBeVisible();
  expect(await screen.findByText(/sub\.json/)).toBeVisible();
  expect(sivigilaJsonApi.fetchData).toHaveBeenCalled();
  expect(screen.getByText("800")).toBeVisible();
  expect(screen.getByText("1285")).toBeVisible();
});

it.each([
  ["a.txt", "{}", /no es compatible/],
  ["a.json", "{", /JSON válido/],
  ["a.json", '{"numFactura":"1","usuarios":[{}]}', /numDocumentoIdObligado/],
  ["a.json", '{"numDocumentoIdObligado":"9","usuarios":[{}]}', /numFactura/],
  ["a.json", '{"numDocumentoIdObligado":"9","numFactura":"1","usuarios":[]}', /usuarios/],
])("rejects %s with %s before uploading", async (name, content, message) => {
  await open();
  select("JSON Régimen Subsidiado", file(name, content));
  expect(await card("Régimen Subsidiado").findByText(message)).toBeVisible();
  expect(card("Régimen Subsidiado").getByText("Error")).toBeVisible();
  expect(submit()).toBeDisabled();
  expect(sivigilaJsonApi.upload).not.toHaveBeenCalled();
});

it("retries only the failed regime and keeps the imported one", async () => {
  vi.mocked(sivigilaJsonApi.upload).mockImplementation(async (target, value) => {
    if (target === "contributivo" && vi.mocked(sivigilaJsonApi.upload).mock.calls.length < 3) throw new ApiError(500, "Falla temporal", null);
    return imported(value.name);
  });
  vi.mocked(sivigilaJsonApi.fetchStatus).mockResolvedValueOnce({ subsidiado: null, contributivo: null }).mockResolvedValue({ subsidiado: imported("sub.json"), contributivo: null });
  await open();
  select("JSON Régimen Subsidiado", file("sub.json"));
  select("JSON Régimen Contributivo", file("con.json"));
  await waitFor(() => expect(submit()).toBeEnabled());
  await waitFor(() => expect(screen.getAllByText("Listo para importar")).toHaveLength(2));
  fireEvent.click(submit());
  expect(await card("Régimen Contributivo").findByText("Falla temporal")).toBeVisible();
  expect(card("Régimen Subsidiado").getByText("Importado")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Reintentar con.json" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(vi.mocked(sivigilaJsonApi.upload).mock.calls.map(([target]) => target)).toEqual(["subsidiado", "contributivo", "contributivo"]);
  expect(await screen.findByRole("tab", { name: "Transacción" })).toBeVisible();
  expect(await screen.findByText(/con\.json/)).toBeVisible();
});

it("does not accept the same file in both regimes", async () => {
  await open();
  const same = file("same.json");
  select("JSON Régimen Subsidiado", same);
  select("JSON Régimen Contributivo", same);
  expect(await card("Régimen Contributivo").findByText("Este archivo ya está seleccionado.")).toBeVisible();
  expect(submit()).toBeDisabled();
});

it("restores the conserved imports and offers a retry when the status cannot be loaded", async () => {
  vi.mocked(sivigilaJsonApi.fetchStatus).mockRejectedValueOnce(new ApiError(500, "Sin estado", null)).mockResolvedValue({ subsidiado: imported("previo.json"), contributivo: null });
  vi.mocked(sivigilaJsonApi.fetchData).mockResolvedValue({ ...tables(), archivos: { subsidiado: imported("previo.json"), contributivo: null } } as never);
  render(<SivigilaJsonPage />, { wrapper: ToastProvider });
  fireEvent.click(await screen.findByRole("button", { name: "Reintentar" }));
  expect(await screen.findByText(/previo\.json/)).toBeVisible();
});

it("shows six real-count indicators and consolidated table tabs", async () => {
 vi.mocked(sivigilaJsonApi.fetchStatus).mockResolvedValue(tables().archivos);
 render(<SivigilaJsonPage />, { wrapper: ToastProvider });
 expect(await screen.findByRole("tab", { name: "Transacción" })).toBeVisible();
 expect(screen.getByRole("tab", { name: "Usuarios" })).toBeVisible();
 expect(screen.getByRole("tab", { name: "Consultas" })).toBeVisible();
 expect(screen.getByRole("tab", { name: "Procedimientos" })).toBeVisible();
 expect(screen.queryByText("Estado de importación")).not.toBeInTheDocument();
 expect(screen.getByText("800")).toBeVisible();
 expect(screen.getByText("1285")).toBeVisible();
 expect(screen.getByText("Régimen Subsidiado")).toBeVisible();
 expect(screen.getByText("Régimen Contributivo")).toBeVisible();
});

it("uses consolidated totals and rows, confirms clear and ignores a late fetch", async () => {
  vi.mocked(sivigilaJsonApi.fetchStatus).mockResolvedValue({ subsidiado: imported("sub.json"), contributivo: imported("con.json") });
  let resolve!: (value: never) => void;
  vi.mocked(sivigilaJsonApi.fetchData).mockImplementationOnce(() => new Promise((done) => { resolve = done; })).mockRejectedValue(new ApiError(404, "No se ha importado ningún archivo.", null));
  render(<SivigilaJsonPage />, { wrapper: ToastProvider });
  await waitFor(() => expect(sivigilaJsonApi.fetchData).toHaveBeenCalled());
  fireEvent.click(screen.getByRole("button", { name: "Limpiar" }));
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByText(/ambos regímenes/)).toBeVisible();
  fireEvent.click(dialog.getByRole("button", { name: "Cancelar" }));
  expect(sivigilaJsonApi.clear).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Limpiar" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Limpiar" }));
  await waitFor(() => expect(sivigilaJsonApi.clear).toHaveBeenCalledTimes(1));
  resolve(tables("LATE") as never);
  await screen.findByText("No se ha importado ningún archivo.");
  expect(screen.queryByText("LATE")).not.toBeInTheDocument();
  expect(screen.queryByText("404")).not.toBeInTheDocument();
  expect(screen.queryByText("Transacciones")).not.toBeInTheDocument();
  expect(screen.queryAllByRole("tab")).toHaveLength(0);
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
});

it("renders totals from the server and shows a visible clear error without losing rows", async () => {
  vi.mocked(sivigilaJsonApi.fetchStatus).mockResolvedValue({ subsidiado: imported("sub.json"), contributivo: imported("con.json") });
  vi.mocked(sivigilaJsonApi.clear).mockRejectedValue(new ApiError(500, "No se pudo limpiar", null));
  render(<SivigilaJsonPage />, { wrapper: ToastProvider });
  expect(await screen.findByText("404")).toBeVisible();
  expect(screen.getByText("457")).toBeVisible();
  expect(screen.getByText("1222")).toBeVisible();
  expect(screen.getByText("BOTH")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Limpiar" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Limpiar" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo limpiar");
  expect(screen.getByText("BOTH", { selector: "td" })).toBeInTheDocument();
});

it("keeps each card's actions in one wrapping row that cannot overflow the card", async () => {
  await open();
  select("JSON Régimen Subsidiado", file("sub.json"));
  await card("Régimen Subsidiado").findByText("Listo para importar");
  const remove = screen.getByRole("button", { name: "Quitar sub.json" });
  const row = remove.parentElement!;
  expect(row).toHaveClass("flex", "flex-wrap");
  expect(remove).toHaveClass("whitespace-nowrap");
  expect(remove).not.toHaveClass("sm:w-36");
});

it("keeps ten rows, pagination, horizontal scrolling and visible-column controls", async () => {
  vi.mocked(sivigilaJsonApi.fetchStatus).mockResolvedValue(tables().archivos);
  const data = tables();
  data.transaccion.rows = Array.from({ length: 11 }, (_, i) => ({ codigo: `ROW-${i}` }));
  data.totales.transaccion = 11;
  vi.mocked(sivigilaJsonApi.fetchData).mockResolvedValue(data as never);
  render(<SivigilaJsonPage />, { wrapper: ToastProvider });
  expect(await screen.findByText("Mostrando 1 a 10 de 11 registros")).toBeVisible();
  expect(screen.queryByText("ROW-10")).not.toBeInTheDocument();
  expect(screen.getByRole("table").parentElement).toHaveClass("overflow-x-auto");
  expect(screen.getByRole("button", { name: /Columnas visibles/ })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "Página siguiente" }));
  expect(screen.getByText("ROW-10")).toBeVisible();
  expect(screen.getByText("Mostrando 11 a 11 de 11 registros")).toBeVisible();
});

it("refetches consolidated totals when one regime expires", async () => {
  const first = tables();
  first.archivos.subsidiado!.expira_en = new Date(Date.now() - 2000).toISOString();
  const remaining = tables("REMAINING");
  remaining.archivos.subsidiado = null;
  remaining.totales.usuarios = 7;
  remaining.regimenes = { subsidiado: 0, contributivo: 10 };
  vi.mocked(sivigilaJsonApi.fetchStatus).mockResolvedValueOnce(first.archivos).mockResolvedValue(remaining.archivos);
  vi.mocked(sivigilaJsonApi.fetchData).mockResolvedValueOnce(first as never).mockResolvedValue(remaining as never);
  render(<SivigilaJsonPage />, { wrapper: ToastProvider });
  expect(await screen.findByText("404")).toBeVisible();
  await waitFor(() => expect(screen.getByText("7")).toBeVisible(), { timeout: 2500 });
  expect(screen.queryByText("404")).not.toBeInTheDocument();
  expect(screen.getByText("REMAINING")).toBeVisible();
  expect(screen.getByText("10", { selector: "p" })).toBeVisible();
  expect(screen.queryByText("800")).not.toBeInTheDocument();
  expect(screen.queryByText("1285")).not.toBeInTheDocument();
});

it("only offers populated tables and selects the first available table", async () => {
  const data = tables();
  data.transaccion.rows = [];
  data.consultas.rows = [];
  vi.mocked(sivigilaJsonApi.fetchStatus).mockResolvedValue(data.archivos);
  vi.mocked(sivigilaJsonApi.fetchData).mockResolvedValue(data);
  render(<SivigilaJsonPage />, { wrapper: ToastProvider });
  expect(await screen.findByRole("tab", { name: "Usuarios" })).toHaveAttribute("aria-selected", "true");
  expect(screen.getAllByRole("tab")).toHaveLength(2);
  expect(screen.queryByRole("tab", { name: "Transacción" })).not.toBeInTheDocument();
  expect(screen.queryByRole("tab", { name: "Consultas" })).not.toBeInTheDocument();
  expect(screen.getByRole("table")).toBeVisible();
});

it("shows an empty state without tables when processed files contain no rows", async () => {
  const data = tables();
  for (const id of ["transaccion", "usuarios", "consultas", "procedimientos"] as const) {
    data[id].rows = [];
    data.totales[id] = 0;
  }
  vi.mocked(sivigilaJsonApi.fetchStatus).mockResolvedValue(data.archivos);
  vi.mocked(sivigilaJsonApi.fetchData).mockResolvedValue(data);
  render(<SivigilaJsonPage />, { wrapper: ToastProvider });
  expect(await screen.findByText("No hay registros procesados.")).toBeVisible();
  expect(screen.queryAllByRole("tab")).toHaveLength(0);
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
});

it.each(["subsidiado", "contributivo"] as const)("uses the server totals with only %s processed", async (regime) => {
  const data = tables();
  data.archivos = { subsidiado: null, contributivo: null };
  data.archivos[regime] = imported("only.json");
  data.regimenes = { subsidiado: 0, contributivo: 0 };
  data.regimenes[regime] = 328;
  vi.mocked(sivigilaJsonApi.fetchStatus).mockResolvedValue(data.archivos);
  vi.mocked(sivigilaJsonApi.fetchData).mockResolvedValue(data);
  render(<SivigilaJsonPage />, { wrapper: ToastProvider });
  expect(await screen.findByText("328")).toBeVisible();
  expect(screen.getByText("0")).toBeVisible();
  expect(screen.getAllByRole("tab")).toHaveLength(4);
  expect(screen.getByText("404")).toBeVisible();
});
