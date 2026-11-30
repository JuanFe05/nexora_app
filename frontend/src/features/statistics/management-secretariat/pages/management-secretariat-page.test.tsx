// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/http/api-error";
import { httpClient } from "@/lib/http/http-client";
import { uploadSerLaboral } from "@/features/statistics/general-consumption/api/ser-laboral-upload";
import type { SerLaboralReport } from "@/features/statistics/general-consumption/types";
import ManagementSecretariatPage from "./management-secretariat-page";

vi.mock("@/lib/http/http-client", () => ({
  httpClient: { get: vi.fn(), getWithMeta: vi.fn() },
}));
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
  filas: [{ sede: "Sede importada" } as SerLaboralReport["filas"][number]],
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
  render(<ManagementSecretariatPage />);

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
  render(<ManagementSecretariatPage />);

  fireEvent.change(screen.getByLabelText("Archivo CSV Ser Laboral"), { target: { files: [csv()] } });

  expect(await screen.findByRole("tab", { name: "Ser Laboral" })).toHaveAttribute("aria-selected", "true");
  expect(screen.getAllByRole("tab")).toHaveLength(1);
  expect(await screen.findByText("Sede importada")).toBeVisible();
  expect(httpClient.getWithMeta).not.toHaveBeenCalled();
});

it("shows only the Facturas Detalladas tab after a successful consultation without an upload", async () => {
  const user = userEvent.setup();
  render(<ManagementSecretariatPage />);

  await consultFacturas(user);

  expect(await screen.findByText("Sede consultada")).toBeVisible();
  expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Facturas Detalladas"]);
  expect(screen.getByRole("tab", { name: "Facturas Detalladas" })).toHaveAttribute("aria-selected", "true");
  expect(screen.getByRole("heading", { level: 2, name: "Resultados" })).toBeVisible();
});

it("keeps the Ser Laboral tab and its rows when the consultation fails, and hides the Facturas tab", async () => {
  const user = userEvent.setup();
  vi.mocked(uploadSerLaboral).mockResolvedValue(serReport());
  vi.mocked(httpClient.getWithMeta).mockRejectedValue(new ApiError(500, "Fallo de la fuente", null));
  render(<ManagementSecretariatPage />);
  fireEvent.change(screen.getByLabelText("Archivo CSV Ser Laboral"), { target: { files: [csv()] } });
  expect(await screen.findByText("Sede importada")).toBeVisible();

  await consultFacturas(user);

  expect(await screen.findByText("No se pudo consultar Facturas Detalladas. Intenta de nuevo.")).toBeVisible();
  expect(screen.queryByRole("tab", { name: "Facturas Detalladas" })).not.toBeInTheDocument();
  expect(screen.getByRole("tab", { name: "Ser Laboral" })).toHaveAttribute("aria-selected", "true");
  expect(screen.getByText("Sede importada")).toBeVisible();
});

it("hides Ser Laboral and shows its error when the import is rejected", async () => {
  vi.mocked(uploadSerLaboral).mockRejectedValue(new ApiError(422, "El CSV no contiene las columnas requeridas.", null));
  render(<ManagementSecretariatPage />);

  fireEvent.change(screen.getByLabelText("Archivo CSV Ser Laboral"), { target: { files: [csv()] } });

  expect(await screen.findByRole("alert")).toHaveTextContent("El CSV no contiene las columnas requeridas.");
  expect(screen.queryByRole("tab")).not.toBeInTheDocument();
});

it("keeps both results when switching tabs without querying again", async () => {
  const user = userEvent.setup();
  vi.mocked(uploadSerLaboral).mockResolvedValue(serReport());
  render(<ManagementSecretariatPage />);
  await consultFacturas(user);
  expect(await screen.findByText("Sede consultada")).toBeVisible();
  fireEvent.change(screen.getByLabelText("Archivo CSV Ser Laboral"), { target: { files: [csv()] } });
  expect(await screen.findByText("Sede importada")).toBeVisible();
  const calls = vi.mocked(httpClient.getWithMeta).mock.calls.length;

  await user.click(screen.getByRole("tab", { name: "Facturas Detalladas" }));
  expect(screen.getByText("Sede consultada")).toBeVisible();
  await user.click(screen.getByRole("tab", { name: "Ser Laboral" }));
  expect(screen.getByText("Sede importada")).toBeVisible();
  expect(vi.mocked(httpClient.getWithMeta).mock.calls.length).toBe(calls);
});
