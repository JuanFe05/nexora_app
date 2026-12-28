// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { ToastProvider } from "@/components/shared/toast/toast-provider";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/http/api-error";
import { sivigilaJsonApi } from "../api/sivigila-json-api";
import type { ImportedFile } from "../types";
import SivigilaJsonPage from "./sivigila-json-page";

vi.mock("../api/sivigila-json-api", () => ({ sivigilaJsonApi: { fetchStatus: vi.fn(), fetchData: vi.fn(), upload: vi.fn() } }));

const imported = (nombre: string): ImportedFile => ({ nombre, tamano: 2048, num_documento_id_obligado: "900", num_factura: "SF1", total_usuarios: 3, importado_en: "2026-01-01T10:00:00Z", expira_en: "2999-01-01T00:00:00Z" });
const file = (name: string, content = '{"numDocumentoIdObligado":"900","numFactura":"SF1","usuarios":[{}]}') => new File([content], name);
const select = (label: string, value: File) => fireEvent.change(screen.getByLabelText(label), { target: { files: [value] } });
const card = (name: string) => within(screen.getByRole("region", { name }));
const submit = () => within(screen.getByRole("dialog")).getByRole("button", { name: "Importar archivos" });
const regime = (name: string) => screen.getByRole("tab", { name });

async function open() {
  render(<SivigilaJsonPage />, { wrapper: ToastProvider });
  const trigger = await screen.findByRole("button", { name: "Importar archivos" });
  await waitFor(() => expect(trigger).toBeEnabled());
  fireEvent.click(trigger);
}

afterEach(cleanup);
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(sivigilaJsonApi.fetchData).mockResolvedValue(Object.fromEntries(["transaccion", "usuarios", "consultas", "procedimientos"].map((key) => [key, { columns: [], rows: [] }])) as never);
  vi.mocked(sivigilaJsonApi.fetchStatus).mockResolvedValue({ subsidiado: null, contributivo: null });
  vi.mocked(sivigilaJsonApi.upload).mockImplementation(async (_regime, value) => imported(value.name));
});

it("shows the title and both regimes without upload cards until the modal opens", async () => {
  render(<SivigilaJsonPage />, { wrapper: ToastProvider });
  expect(screen.getByRole("heading", { name: "Notificación SIVIGILA JSON" })).toBeVisible();
  await waitFor(() => expect(regime("Régimen Subsidiado")).toBeVisible());
  expect(regime("Régimen Contributivo")).toBeEnabled();
  expect(await screen.findByText("No se ha importado ningún archivo.")).toBeVisible();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "Régimen Subsidiado" })).not.toBeInTheDocument();
});

it("walks a file through its states, imports one regime and updates the page", async () => {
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
  expect(regime("Régimen Subsidiado")).toBeVisible();
  expect(screen.getByText(/sub\.json/)).toBeVisible();
  fireEvent.click(regime("Régimen Contributivo"));
  expect(await screen.findByText("No se ha importado ningún archivo.")).toBeVisible();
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
  expect(regime("Régimen Subsidiado")).toBeVisible();
  fireEvent.click(regime("Régimen Contributivo"));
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
  render(<SivigilaJsonPage />, { wrapper: ToastProvider });
  fireEvent.click(await screen.findByRole("button", { name: "Reintentar" }));
  expect(await screen.findByText(/previo\.json/)).toBeVisible();
});

it("shows four indicators and table tabs instead of status cards", async () => {
 render(<SivigilaJsonPage />, { wrapper: ToastProvider });
 expect(await screen.findByRole("tab", { name: "Transacción" })).toBeVisible();
 expect(screen.getByRole("tab", { name: "Usuarios" })).toBeVisible();
 expect(screen.getByRole("tab", { name: "Consultas" })).toBeVisible();
 expect(screen.getByRole("tab", { name: "Procedimientos" })).toBeVisible();
 expect(screen.queryByText("Estado de importación")).not.toBeInTheDocument();
});

it("keeps a late response out of the other regime and clears expired data", async () => {
  vi.mocked(sivigilaJsonApi.fetchStatus).mockResolvedValue({ subsidiado: imported("sub.json"), contributivo: imported("con.json") });
  let resolve!: (value: Awaited<ReturnType<typeof sivigilaJsonApi.fetchData>>) => void;
  vi.mocked(sivigilaJsonApi.fetchData).mockImplementation((target) => target === "subsidiado" ? new Promise((done) => { resolve = done; }) : Promise.reject(new ApiError(404, "Expirado", null)));
  render(<SivigilaJsonPage />, { wrapper: ToastProvider });
  await waitFor(() => expect(sivigilaJsonApi.fetchData).toHaveBeenCalledWith("subsidiado", expect.any(AbortSignal)));
  fireEvent.click(regime("Régimen Contributivo"));
  expect(await screen.findByText("No se ha importado ningún archivo.")).toBeVisible();
  resolve(Object.fromEntries(["transaccion", "usuarios", "consultas", "procedimientos"].map((id) => [id, { columns: [{ id: "codigo", label: "codigo", type: "text" }], rows: [{ codigo: "PRIVATE-SUB" }] }])) as never);
  await waitFor(() => expect(screen.queryByText("PRIVATE-SUB")).not.toBeInTheDocument());
  expect(screen.queryByText(/sub\.json/)).not.toBeInTheDocument();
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
