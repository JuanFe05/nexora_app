// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HelmetProvider } from "react-helmet-async";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/shared/toast/toast-provider";
import * as api from "../api/storage-api";
import StorageSettingsPage from "./storage-settings-page";

const { hasPermission } = vi.hoisted(() => ({ hasPermission: vi.fn() }));
vi.mock("@/features/auth/use-auth", () => ({ useAuth: () => ({ hasPermission }) }));
vi.mock("../api/storage-api");

const SHARE = "\\\\PC-ARCHIVOS\\Almacenamiento";
const config: api.StorageConfig = {
  nombre: "Almacenamiento de soportes", ruta_raiz: `${SHARE}\\Facturacion`, recurso_compartido: SHARE, carpeta_destino: "Facturacion",
  carpeta_admisiones: "Admisiones", patron_admisiones: "{EMPRESA}/Admisiones/{NUMERO_ADMISION}/", carpeta_transacciones: "Transacciones", patron_transacciones: "{EMPRESA}/Transacciones/{NUMERO_TRANSACCION}/", carpeta_correcciones: "correcciones",
  estado: "disponible", disponible: true, mensaje: "La ruta está disponible y tiene los permisos necesarios.",
  fecha_actualizacion: "2026-12-01T10:00:00Z", usuario_actualiza: "Ana Perez",
};
const mount = () => render(<HelmetProvider><ToastProvider><StorageSettingsPage /></ToastProvider></HelmetProvider>);

beforeEach(() => {
  hasPermission.mockReturnValue(true);
  vi.mocked(api.getStorage).mockResolvedValue(config);
  vi.mocked(api.browseFolders).mockImplementation(async (path) => path === undefined
    ? [{ nombre: SHARE, ruta: SHARE }]
    : path === SHARE ? [{ nombre: "Facturacion", ruta: `${SHARE}\\Facturacion` }, { nombre: "Soportes 2026", ruta: `${SHARE}\\Soportes 2026` }] : []);
});
afterEach(() => { cleanup(); vi.resetAllMocks(); });

const region = (name: string) => screen.findByRole("region", { name });

it("loads the saved configuration, status, previews, info panel and last update", async () => {
  mount();
  const root = await region("Carpeta principal");
  expect(within(root).getByLabelText("Ruta de la carpeta principal")).toHaveValue(`${SHARE}\\Facturacion`);
  expect(within(root).getByText("Disponible", { selector: "[aria-live]" })).toBeVisible();
  const paths = await region("Configuración de rutas");
  expect(within(paths).getByLabelText("Carpeta principal de admisiones")).toHaveValue("Admisiones");
  expect(within(paths).getByLabelText("Patrón de carpeta de cada admisión")).toHaveValue("{EMPRESA}/Admisiones/{NUMERO_ADMISION}/");
  expect(within(paths).getByLabelText("Patrón de carpeta de cada transacción")).toHaveValue("{EMPRESA}/Transacciones/{NUMERO_TRANSACCION}/");
  expect(within(paths).getByLabelText("Vista previa de ruta de admisiones")).toHaveTextContent("ADM-75006");
  expect(within(paths).getByLabelText("Vista previa de ruta de transacciones")).toHaveTextContent("TRA-001");
  expect(screen.getByText(/Ana Perez/)).toBeVisible();
  expect(screen.getByRole("complementary", { name: "Información importante" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Guardar configuración" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Descartar cambios" })).toBeDisabled();
});

it("updates the preview live without persisting, and discards back to the saved values", async () => {
  const user = userEvent.setup();
  mount();
  const paths = await region("Configuración de rutas");
  const folder = within(paths).getByLabelText("Carpeta principal de admisiones");
  await user.clear(folder);
  await user.type(folder, "Ingresos");
  expect(within(paths).getByLabelText("Patrón de carpeta de cada admisión")).toHaveValue("{EMPRESA}/Ingresos/{NUMERO_ADMISION}/");
  expect(within(paths).getByLabelText("Vista previa de ruta de admisiones")).toHaveTextContent("Ingresos/");
  expect(api.saveStorage).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Descartar cambios" }));
  expect(within(paths).getByLabelText("Carpeta principal de admisiones")).toHaveValue("Admisiones");
});

it("blocks saving a pattern that loses a required variable", async () => {
  const user = userEvent.setup();
  mount();
  const paths = await region("Configuración de rutas");
  const pattern = within(paths).getByLabelText("Patrón de carpeta de cada transacción");
  await user.clear(pattern);
  await user.type(pattern, "Transacciones");
  expect(await within(paths).findByRole("alert")).toHaveTextContent("{EMPRESA}");
  expect(screen.getByRole("button", { name: "Guardar configuración" })).toBeDisabled();
});

it("saves root and both patterns in one operation and shows the new update", async () => {
  const user = userEvent.setup();
  const updated = { ...config, carpeta_admisiones: "Ingresos", patron_admisiones: "{EMPRESA}/Ingresos/{NUMERO_ADMISION}/", fecha_actualizacion: "2026-12-02T10:00:00Z", usuario_actualiza: "Luis Gomez" };
  vi.mocked(api.saveStorage).mockResolvedValue(updated);
  mount();
  const paths = await region("Configuración de rutas");
  const folder = within(paths).getByLabelText("Carpeta principal de admisiones");
  await user.clear(folder);
  await user.type(folder, "Ingresos");
  await user.click(screen.getByRole("button", { name: "Guardar configuración" }));
  expect(api.saveStorage).toHaveBeenCalledExactlyOnceWith({
    ruta_raiz: `${SHARE}\\Facturacion`, carpeta_admisiones: "Ingresos", patron_admisiones: "{EMPRESA}/Ingresos/{NUMERO_ADMISION}/",
    carpeta_transacciones: "Transacciones", patron_transacciones: "{EMPRESA}/Transacciones/{NUMERO_TRANSACCION}/", carpeta_correcciones: "correcciones",
  });
  expect(await screen.findByText(/Luis Gomez/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Guardar configuración" })).toBeDisabled();
});

it("keeps the draft and reports the error when saving fails", async () => {
  const user = userEvent.setup();
  vi.mocked(api.saveStorage).mockRejectedValue(new Error("boom"));
  mount();
  const root = await region("Carpeta principal");
  await user.click(within(root).getByRole("button", { name: "Limpiar" }));
  await user.type(within(root).getByLabelText("Ruta de la carpeta principal"), "X");
  await user.click(screen.getByRole("button", { name: "Guardar configuración" }));
  expect(await screen.findByText("boom")).toBeVisible();
  expect(within(root).getByLabelText("Ruta de la carpeta principal")).toHaveValue("X");
});

it("selects a folder with the server-side picker and clears the field", async () => {
  const user = userEvent.setup();
  mount();
  const root = await region("Carpeta principal");
  const field = within(root).getByLabelText("Ruta de la carpeta principal");
  await user.clear(field);
  await user.type(field, SHARE);
  await user.click(within(root).getByRole("button", { name: "Seleccionar carpeta" }));
  const dialog = await screen.findByRole("dialog");
  await user.click(await within(dialog).findByRole("button", { name: `Expandir ${SHARE}` }));
  await user.click(await within(dialog).findByRole("button", { name: "Soportes 2026" }));
  await user.click(within(dialog).getByRole("button", { name: "Confirmar selección" }));
  expect(within(root).getByLabelText("Ruta de la carpeta principal")).toHaveValue(`${SHARE}\\Soportes 2026`);
  expect(api.saveStorage).not.toHaveBeenCalled();
  await user.click(within(root).getByRole("button", { name: "Limpiar" }));
  expect(within(root).getByLabelText("Ruta de la carpeta principal")).toHaveValue("");
  expect(screen.getByRole("button", { name: "Guardar configuración" })).toBeDisabled();
});

it("asks for the network path before browsing when nothing is typed", async () => {
  vi.mocked(api.getStorage).mockResolvedValue({ ...config, ruta_raiz: null, recurso_compartido: null, carpeta_destino: null, estado: "sin_configurar", disponible: false, mensaje: "Aún no se ha configurado la ruta de almacenamiento." });
  vi.mocked(api.browseFolders).mockResolvedValue([]);
  const user = userEvent.setup();
  mount();
  expect(await screen.findByText("Sin configurar", { selector: "[aria-live]" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Seleccionar carpeta" }));
  expect(await screen.findByText(/Escriba primero la ruta de red/)).toBeVisible();
});

it.each([
  ["desconectada", "Desconectada"],
  ["sin_permisos", "Sin permisos"],
  ["carpeta_no_existe", "Carpeta no encontrada"],
])("shows the %s state reported by the backend, never as available", async (estado, label) => {
  vi.mocked(api.getStorage).mockResolvedValue({ ...config, estado, disponible: false, mensaje: "Mensaje del servidor." });
  mount();
  const root = await region("Carpeta principal");
  expect(within(root).getByText(label, { selector: "[aria-live]" })).toBeVisible();
  expect(within(root).queryByText("Disponible", { selector: "[aria-live]" })).not.toBeInTheDocument();
  expect(within(root).getByRole("alert")).toHaveTextContent("Mensaje del servidor.");
});

it("is read-only without the manage permission", async () => {
  hasPermission.mockReturnValue(false);
  mount();
  const root = await region("Carpeta principal");
  expect(within(root).getByLabelText("Ruta de la carpeta principal")).toBeDisabled();
  for (const name of ["Seleccionar carpeta", "Limpiar", "Descartar cambios", "Guardar configuración"]) expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
});

it("gives the three root-folder buttons the same 48 px height, independent of their state", async () => {
  mount();
  const root = await region("Carpeta principal");
  const buttons = ["Seleccionar carpeta", "Limpiar", "Probar conexión"].map(name => within(root).getByRole("button", { name }));
  for (const button of buttons) expect(button).toHaveClass("h-12", "py-0");
  expect(buttons[2]).not.toHaveClass("h-10");
});

it("shows Información importante once, inside Carpeta principal and before the path field", async () => {
  mount();
  const root = await region("Carpeta principal");
  const panels = screen.getAllByRole("complementary", { name: "Información importante" });
  expect(panels).toHaveLength(1);
  expect(root).toContainElement(panels[0]);
  expect(within(panels[0]).getAllByRole("listitem")).toHaveLength(5);
  const field = within(root).getByLabelText("Ruta de la carpeta principal");
  expect(panels[0].compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  for (const name of ["Descartar cambios", "Guardar configuración"]) expect(screen.getByRole("button", { name })).toHaveClass("h-12", "py-0");
});

it("uses the requested header and description", async () => {
  mount();
  expect(await screen.findByRole("heading", { level: 1, name: "Ruta de almacenamiento" })).toBeVisible();
  expect(screen.getByText("Configura la carpeta principal y las rutas donde se organizarán los soportes documentales.")).toBeVisible();
});

it("tests the connection of the typed path and shows the backend message without saving", async () => {
  const user = userEvent.setup();
  vi.mocked(api.validateStorage).mockResolvedValue({ valida: false, mensaje: "La carpeta indicada no existe en el recurso compartido.", estado: "carpeta_no_existe" });
  mount();
  const root = await region("Carpeta principal");
  await user.click(within(root).getByRole("button", { name: "Probar conexión" }));
  expect(api.validateStorage).toHaveBeenCalledWith(expect.objectContaining({ ruta_raiz: `${SHARE}\\Facturacion` }));
  expect(await within(root).findByRole("alert")).toHaveTextContent("no existe en el recurso compartido");
  expect(api.saveStorage).not.toHaveBeenCalled();
});
