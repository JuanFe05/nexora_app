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
  recursos_autorizados: true, disponible: true, mensaje: "La ruta está disponible y tiene los permisos necesarios.",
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

it("shows share, destination folder, full path, status and last change in one card", async () => {
  mount();
  const card = await screen.findByRole("region", { name: "Almacenamiento de soportes" });
  expect(within(card).getByText(SHARE)).toBeVisible();
  expect(within(card).getByText("Facturacion")).toBeVisible();
  expect(within(card).getByText(`${SHARE}\\Facturacion`)).toBeVisible();
  expect(within(card).getByText("Configurado", { selector: "[aria-live]" })).toBeVisible();
  for (const note of ["La carpeta debe estar compartida en la red.", "El servidor de NEXORA debe tener acceso de lectura y escritura.", "Los cambios de ubicación se aplicarán a los nuevos envíos.", "Los archivos existentes no se moverán automáticamente."]) expect(within(card).getByText(note)).toBeVisible();
  expect(within(card).getByText(/Ana Perez/)).toBeVisible();
  for (const name of ["Cambiar carpeta", "Validar acceso", "Guardar cambios"]) expect(within(card).getByRole("button", { name })).toBeVisible();
  expect(within(card).getByRole("button", { name: "Guardar cambios" })).toBeDisabled();
});

it("explains that a share must be authorized on the server when none exists", async () => {
  vi.mocked(api.getStorage).mockResolvedValue({ ...config, ruta_raiz: null, recurso_compartido: null, carpeta_destino: null, recursos_autorizados: false, disponible: false, mensaje: "No hay recursos compartidos autorizados." });
  mount();
  expect(await screen.findByText(/Primero debe configurarse el acceso al recurso compartido desde el servidor/)).toBeVisible();
  expect(screen.getByText("Sin configurar", { selector: "[aria-live]" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Cambiar carpeta" })).toBeDisabled();
});

it("hides the actions without the manage permission", async () => {
  hasPermission.mockReturnValue(false);
  mount();
  await screen.findByRole("region", { name: "Almacenamiento de soportes" });
  expect(screen.queryByRole("button", { name: "Cambiar carpeta" })).not.toBeInTheDocument();
});

async function pickSoportes(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: "Cambiar carpeta" }));
  const dialog = await screen.findByRole("dialog");
  await user.click(await within(dialog).findByRole("button", { name: `Expandir ${SHARE}` }));
  await user.click(await within(dialog).findByRole("button", { name: "Soportes 2026" }));
  expect(within(dialog).getByText(`${SHARE}\\Soportes 2026`)).toBeVisible();
  return dialog;
}

it("browses the backend tree, validates the selected folder and saves only after confirmation", async () => {
  const user = userEvent.setup();
  vi.mocked(api.validateStorage).mockResolvedValue({ valida: true, mensaje: "La ruta está disponible y tiene los permisos necesarios." });
  vi.mocked(api.saveStorage).mockResolvedValue({ ...config, ruta_raiz: `${SHARE}\\Soportes 2026`, carpeta_destino: "Soportes 2026" });
  mount();
  const dialog = await pickSoportes(user);
  expect(api.browseFolders).toHaveBeenCalledWith();
  expect(api.browseFolders).toHaveBeenCalledWith(SHARE);
  await user.click(within(dialog).getByRole("button", { name: "Confirmar selección" }));
  const card = await screen.findByRole("region", { name: "Almacenamiento de soportes" });
  expect(within(card).getByText(`${SHARE}\\Soportes 2026`)).toBeVisible();
  expect(within(card).getByRole("button", { name: "Guardar cambios" })).toBeDisabled();
  await user.click(within(card).getByRole("button", { name: "Validar acceso" }));
  expect(api.validateStorage).toHaveBeenCalledWith(`${SHARE}\\Soportes 2026`);
  await user.click(await within(card).findByRole("button", { name: "Guardar cambios" }));
  expect(api.saveStorage).not.toHaveBeenCalled();
  await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Guardar" }));
  expect(api.saveStorage).toHaveBeenCalledWith(`${SHARE}\\Soportes 2026`);
  expect(await screen.findByText("Soportes 2026")).toBeVisible();
});

it("keeps the current configuration when the picker is cancelled", async () => {
  const user = userEvent.setup();
  mount();
  const dialog = await pickSoportes(user);
  await user.click(within(dialog).getByRole("button", { name: "Cancelar" }));
  expect(api.saveStorage).not.toHaveBeenCalled();
  const card = await screen.findByRole("region", { name: "Almacenamiento de soportes" });
  expect(within(card).getByText(`${SHARE}\\Facturacion`)).toBeVisible();
});

it("blocks saving when the validation fails", async () => {
  const user = userEvent.setup();
  vi.mocked(api.validateStorage).mockResolvedValue({ valida: false, mensaje: "El directorio no tiene permiso de escritura." });
  mount();
  const dialog = await pickSoportes(user);
  await user.click(within(dialog).getByRole("button", { name: "Confirmar selección" }));
  const card = await screen.findByRole("region", { name: "Almacenamiento de soportes" });
  await user.click(within(card).getByRole("button", { name: "Validar acceso" }));
  expect(await within(card).findByText("El directorio no tiene permiso de escritura.")).toBeVisible();
  expect(within(card).getByRole("button", { name: "El directorio no tiene permiso de escritura." })).toBeVisible();
  expect(within(card).getByText("Configurado", { selector: "[aria-live]" })).toBeVisible();
  expect(within(card).getByRole("button", { name: "Guardar cambios" })).toBeDisabled();
});

it("never says Configurado when the backend reports the saved path as unreachable", async () => {
  vi.mocked(api.getStorage).mockResolvedValue({ ...config, disponible: false, mensaje: "El recurso compartido no está disponible." });
  mount();
  const card = await screen.findByRole("region", { name: "Almacenamiento de soportes" });
  expect(within(card).getByText("No disponible", { selector: "[aria-live]" })).toBeVisible();
  expect(within(card).queryByText("Configurado")).not.toBeInTheDocument();
  expect(within(card).getByRole("alert")).toHaveTextContent("El recurso compartido no está disponible.");
});

it("copies the shared location and the full path", async () => {
  const user = userEvent.setup();
  mount();
  const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  await user.click(await screen.findByRole("button", { name: "Copiar ubicación compartida" }));
  await user.click(screen.getByRole("button", { name: "Copiar ruta completa" }));
  expect(writeText.mock.calls.map(([value]) => value)).toEqual([SHARE, `${SHARE}\\Facturacion`]);
});

it("uses the requested header, description and action icons", async () => {
  mount();
  expect(await screen.findByRole("heading", { level: 1, name: "Ruta de almacenamiento" })).toBeVisible();
  expect(screen.getByText("Configure la carpeta de red donde se almacenarán los soportes del módulo de Envío de Soportes.")).toBeVisible();
  const icon = (name: string) => screen.getByRole("button", { name }).querySelector("svg");
  expect(icon("Cambiar carpeta")).toHaveClass("lucide-folder-search");
  expect(icon("Validar acceso")).toHaveClass("lucide-shield-check");
  expect(icon("Guardar cambios")).toHaveClass("lucide-save");
});
