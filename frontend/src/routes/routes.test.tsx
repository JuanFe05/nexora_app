// @vitest-environment jsdom
import { ToastProvider } from "@/components/shared/toast/toast-provider";
import "@testing-library/jest-dom/vitest";
import html from "../../index.html?raw";
import { Suspense } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HelmetProvider } from "react-helmet-async";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { routes } from "./index";
import { httpClient } from "@/lib/http/http-client";
import { bogotaDay } from "@/features/billing/format-datetime";

const { auth } = vi.hoisted(() => ({
  auth: {
    status: "authenticated",
    permissions: [] as string[],
    roles: [] as string[],
    hasPermission: (code: string): boolean => auth.permissions.includes(code),
  },
}));
vi.mock(import("@/lib/http/http-client"), async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, httpClient: { ...actual.httpClient, get: vi.fn() } };
});
vi.mock("@/features/auth/use-auth", () => ({ useAuth: () => auth }));
vi.mock("@/components/layout/app-layout", () => ({
  default: () => <Outlet />,
}));
vi.mock("@/pages/others/auth/layout", () => ({ default: () => <Outlet /> }));
// Existing features use page stubs; billing cases exercise the real pages against a mocked HTTP client.
vi.mock("@/features/profile/pages/profile-page", () => ({
  default: () => <h1>Perfil de usuario</h1>,
}));
vi.mock("@/features/users/pages/users-page", () => ({
  default: () => <h1>Usuarios</h1>,
}));
vi.mock("@/features/permissions/pages/permissions-page", () => ({
  default: () => <h1>Permisos</h1>,
}));
vi.mock("@/features/moderator-fees/pages/moderator-fees-page", () => ({ default: () => <h1>Cuotas Moderadoras</h1> }));
vi.mock("@/features/roles/pages/roles-page", () => ({
  default: () => <h1>Roles</h1>,
}));
vi.mock(
  "@/features/statistics/detailed-invoices/pages/detailed-invoices-page",
  () => ({ default: () => <h1>Facturas Detalladas</h1> }),
);
vi.mock("@/features/statistics/vital-signs/pages/vital-signs-page", () => ({ default: () => <h1>Signos Vitales</h1> }));
vi.mock("@/features/statistics/admissions/pages/admissions-page", () => ({ default: () => <h1>Admisiones</h1> }));
vi.mock("@/features/statistics/triage/pages/triage-page", () => ({ default: () => <h1>Triaje</h1> }));
vi.mock("@/features/statistics/lab-consumption/pages/lab-consumption-page", () => ({ default: () => <h1>Consumo de Laboratorio</h1> }));
afterEach(cleanup);
beforeEach(() => {
  auth.status = "authenticated";
  auth.permissions = [];
  auth.roles = [];
  vi.mocked(httpClient.get).mockReset();
});

function mount(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <HelmetProvider>
      <ToastProvider>
        <Suspense fallback="Cargando">
          <RouterProvider router={router} />
        </Suspense>
      </ToastProvider>
    </HelmetProvider>,
  );
  return router;
}

describe("título global de la pestaña", () => {
  it("muestra solo Nexora antes de cargar React", () => {
    expect(new DOMParser().parseFromString(html, "text/html").title).toBe("Nexora");
  });

  it.each([
    ["/", "authenticated", "heading", "Inicio", "Inicio"],
    ["/signin", "anonymous", "button", "Iniciar sesión", "Iniciar sesión"],
    ["/ruta-inexistente", "authenticated", "heading", "ERROR", "Página no encontrada"],
  ])("conserva el título global y la descripción en %s", async (path, status, role, name, description) => {
    auth.status = status;
    const title = document.createElement("title");
    title.textContent = new DOMParser().parseFromString(html, "text/html").title;
    document.head.append(title);
    try {
      const router = mount(path);
      expect(await screen.findByRole(role, { name })).toBeVisible();
      expect(router.state.location.pathname).toBe(path);
      expect(document.title).toBe("Nexora");
      expect(document.querySelectorAll("title")).toHaveLength(1);
      expect(document.head.querySelector('meta[name="description"]')).toHaveAttribute("content", description);
    } finally {
      cleanup();
      title.remove();
    }
  });
});

const billingPages = [
  ["catalogos/admisiones", "Radicador Admisiones", "catalogs/admisiones", "paciente", "Sari Alegria"],
  ["catalogos/transacciones", "Radicador Transacciones", "catalogs/transacciones", "paciente", "Sari Alegria"],
  ["catalogos/empresas", "Empresas", "catalogs/empresas", "nombre_empresa", "Empresa de prueba"],
  ["catalogos/pacientes", "Pacientes", "catalogs/pacientes", "primer_nombre", "Ana"],
  ["catalogos/tipos-empresas", "Tipos de empresas", "catalogs/tipos-empresas", "descripcion", "Pública"],
  ["catalogos/tipos-documentos", "Tipos de documentos", "catalogs/tipos-documentos", "descripcion", "Cédula"],
  ["catalogos/sexos", "Sexos", "catalogs/sexos", "descripcion", "Femenino"],
  ["catalogos/estados-origen", "Estados de origen", "catalogs/estados-origen", "nombre", "Activo"],
  ["sincronizacion", "Sincronización de Datos", "sync/runs", "consulta", "Completa"],
];
const billingPermissions = ["facturacion.catalogos.ver", "facturacion.sincronizacion.ver"];

describe("Facturación", () => {
  it("allows preauditar-only users into returns", async () => {
    auth.permissions = ["facturacion.devoluciones.preauditar"];
    vi.mocked(httpClient.get).mockRejectedValue(new Error("No disponible"));
    const router = mount("/operaciones/devoluciones");
    expect(await screen.findByRole("tab", { name: /Devoluciones creadas/ }, { timeout: 5000 })).toBeVisible();
    expect(screen.queryByRole("tab", { name: /Devoluciones por revisar/ })).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/operaciones/devoluciones");
  });
  it.each([false, true])("restricts correction-only access to return mode: %s", async returnMode => {
    auth.permissions = ["facturacion.devoluciones.corregir"];
    vi.mocked(httpClient.get).mockRejectedValue(new Error("No disponible"));
    const router = mount("/facturacion/envio-soportes" + (returnMode ? "?devolucion=d1" : ""));
    if (returnMode) {
      expect(await screen.findByRole("link", { name: "Volver a Mis devoluciones" })).toBeVisible();
      expect(screen.queryByRole("search")).toBeNull();
      expect(router.state.location.pathname).toBe("/facturacion/envio-soportes");
    } else {
      expect(await screen.findByRole("heading", { name: "Inicio" })).toBeVisible();
      expect(httpClient.get).not.toHaveBeenCalled();
    }
  });
  it("preserves normal support search for support viewers", async () => {
    auth.permissions = ["facturacion.soportes.ver"];
    mount("/facturacion/envio-soportes");
    expect(await screen.findByRole("search", { name: "Consultar registro" })).toBeVisible();
  });

  it.each(billingPages)("exige rol y permiso para %s", async (path) => {
    auth.roles = ["COOR_FACTURACION"];
    auth.permissions = billingPermissions;
    const router = mount(`/facturacion/${path}`);
    expect(await screen.findByRole("heading", { name: "Inicio" })).toBeVisible();
    expect(router.state.location.pathname).toBe("/");
    expect(router.state.historyAction).toBe("REPLACE");
    expect(httpClient.get).not.toHaveBeenCalled();
  });

  it.each([["catalogos/empresas", billingPermissions[1]], ["sincronizacion", billingPermissions[0]]])(
    "redirige al administrador sin el permiso correspondiente a %s", async (path, permission) => {
      auth.roles = ["ADMINISTRADOR"];
      auth.permissions = [permission];
      const router = mount(`/facturacion/${path}`);
      expect(await screen.findByRole("heading", { name: "Inicio" })).toBeVisible();
      expect(router.state.location.pathname).toBe("/");
      expect(router.state.historyAction).toBe("REPLACE");
      expect(httpClient.get).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["/facturacion/envio-soportes", "facturacion.soportes.ver", "COOR_FACTURACION"],
    ["/configuracion/almacenamiento", "facturacion.almacenamiento.ver", null],
  ])("protege %s con su permiso", async (path, permission, role) => {
    auth.roles = role ? [role] : ["ADMINISTRADOR"];
    auth.permissions = [];
    let router = mount(path);
    expect(await screen.findByRole("heading", { name: "Inicio" })).toBeVisible();
    expect(router.state.location.pathname).toBe("/");
    cleanup();
    auth.roles = ["ADMINISTRADOR"];
    auth.permissions = [permission];
    router = mount(path);
    await waitFor(() => expect(router.state.location.pathname).toBe(path));
    expect(screen.queryByRole("heading", { name: "Inicio" })).not.toBeInTheDocument();
  });

  it.each(billingPages)("muestra la página de solo lectura %s", async (path, title, endpoint, field, value) => {
    auth.roles = ["ADMINISTRADOR"];
    auth.permissions = [billingPermissions[path === "sincronizacion" ? 1 : 0]];
    const isSync = path === "sincronizacion";
    vi.mocked(httpClient.get).mockImplementation(async (url) => url === "/billing/sync/schedule"
      ? { estado: "INACTIVA", frecuencia: "DIARIA", hora_programada: "06:00", zona_horaria: "America/Bogota", proxima_ejecucion: "2026-06-03T06:00:00-05:00", ultimo_latido: null, tipo_sincronizacion: "RECONCILIACION", estrategia_deteccion: "RECONCILIACION_HASH", cambio_tracking_disponible: null, intervalo_reconciliacion_horas: 24, ultima_ejecucion_exitosa: null, ultima_reconciliacion_completa: null, ultimo_resultado: null }
      : { items: [{ id: 1, [field]: isSync ? "COMPLETA" : value, ...(isSync ? { estado: "SUCCESS", tipo_ejecucion: "AUTOMATICA", fecha_inicio_ventana: "2026-06-01", fecha_fin_ventana: "2026-06-02" } : {}) }], total: 1, limit: 25, offset: 0 });
    const router = mount(`/facturacion/${path}`);
    expect(await screen.findByRole("heading", { level: 1, name: title })).toBeVisible();
    const table = within(screen.getByRole("table", { name: title }));
    expect(await table.findByRole("cell", { name: value })).toBeVisible();
    expect(table.queryByRole("columnheader", { name: "ID" })).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/facturacion/${path}`);
    const ranged = path === "catalogos/admisiones" || path === "catalogos/transacciones";
    expect(httpClient.get).toHaveBeenCalledWith(
      ranged ? expect.stringMatching(new RegExp(`^/billing/${endpoint}\\?limit=10&offset=0&fecha_inicial=\\d{4}-\\d{2}-\\d{2}&fecha_final=\\d{4}-\\d{2}-\\d{2}$`))
        : `/billing/${endpoint}?limit=10&offset=0`,
      { signal: expect.any(AbortSignal) },
    );
    if (!isSync && !ranged) expect(httpClient.get).toHaveBeenCalledTimes(1);
    if (["catalogos/admisiones", "catalogos/transacciones", "catalogos/empresas", "catalogos/pacientes"].includes(path)) {
      fireEvent.change(screen.getByRole("searchbox", { name: `Buscar en ${title}` }), { target: { value: "Ana & José" } });
      await waitFor(() => expect(httpClient.get).toHaveBeenLastCalledWith(
        expect.stringMatching(new RegExp(`^/billing/${endpoint}\\?limit=10&offset=0&q=Ana\\+%26\\+Jos%C3%A9(&fecha_inicial=.+&fecha_final=.+)?$`)), { signal: expect.any(AbortSignal) },
      ));
    } else {
      expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
    }
    if (path === "sincronizacion") {
      expect(screen.getByText("La sincronización aún no está habilitada desde esta pantalla.")).toBeVisible();
      expect(screen.queryByRole("button", { name: "Sincronización manual" })).not.toBeInTheDocument();
      expect(await screen.findByText("Inactiva")).toBeVisible();
    }
  });

  it("consulta la página siguiente usando el total del servidor", async () => {
    auth.roles = ["ADMINISTRADOR"];
    auth.permissions = [billingPermissions[0]];
    vi.mocked(httpClient.get)
      .mockResolvedValueOnce({ items: [{ id: 1, nombre_empresa: "Primera" }], total: 26, limit: 25, offset: 0 })
      .mockResolvedValueOnce({ items: [{ id: 26, nombre_empresa: "Segunda" }], total: 26, limit: 10, offset: 10 });
    mount("/facturacion/catalogos/empresas");
    expect(await screen.findByRole("cell", { name: "Primera" })).toBeVisible();
    fireEvent.click(screen.getByLabelText("Página 2"));
    expect(await screen.findByRole("cell", { name: "Segunda" })).toBeVisible();
    expect(screen.queryByRole("cell", { name: "Primera" })).not.toBeInTheDocument();
    expect(httpClient.get).toHaveBeenLastCalledWith("/billing/catalogs/empresas?limit=10&offset=10", { signal: expect.any(AbortSignal) });
  });

  it("Sincronización de Datos muestra todos los registros de la página sin scroll vertical propio", async () => {
    auth.roles = ["ADMINISTRADOR"];
    auth.permissions = [billingPermissions[1]];
    vi.mocked(httpClient.get).mockImplementation(async (url) => url === "/billing/sync/schedule"
      ? { estado: "ACTIVA", frecuencia: "DIARIA", hora_programada: "06:00", zona_horaria: "America/Bogota", proxima_ejecucion: "2026-06-03T11:00:00Z", ultimo_latido: null, tipo_sincronizacion: "RECONCILIACION", estrategia_deteccion: "RECONCILIACION_HASH", cambio_tracking_disponible: null, intervalo_reconciliacion_horas: 24, ultima_ejecucion_exitosa: null, ultima_reconciliacion_completa: null, ultimo_resultado: null }
      : { items: [], total: 0, limit: 25, offset: 0 });
    mount("/facturacion/sincronizacion");
    const table = await screen.findByRole("table", { name: "Sincronización de Datos" });
    expect(table.closest("section")).not.toHaveClass("max-h-full");
    expect(table.parentElement).toHaveClass("overflow-x-auto");
    expect(table.parentElement).not.toHaveClass("overflow-auto");
  });

  it("los catálogos inician con 10 registros por página y no fuerzan la altura de la tarjeta", async () => {
    auth.roles = ["ADMINISTRADOR"];
    auth.permissions = [billingPermissions[0]];
    vi.mocked(httpClient.get).mockResolvedValue({ items: [], total: 0, limit: 10, offset: 0 });
    mount("/facturacion/catalogos/empresas");
    const table = await screen.findByRole("table", { name: "Empresas" });
    expect(httpClient.get).toHaveBeenCalledWith("/billing/catalogs/empresas?limit=10&offset=0", { signal: expect.any(AbortSignal) });
    expect(table.closest("section")).not.toHaveClass("flex-1");
    expect(table.parentElement).toHaveClass("overflow-x-auto");
    expect(table.parentElement).not.toHaveClass("overflow-auto");
  });

  it.each(["admisiones", "transacciones"])("%s se consulta por el período elegido: 7 días por defecto, aplicar vuelve a la página 1 y un período inválido no consulta", async (slug) => {
    auth.roles = ["ADMINISTRADOR"];
    auth.permissions = [billingPermissions[0]];
    vi.mocked(httpClient.get).mockResolvedValue({ items: [], total: 0, limit: 10, offset: 0 });
    mount(`/facturacion/catalogos/${slug}`);
    const form = await screen.findByRole("form", { name: "Periodo de consulta" });
    const first = String(vi.mocked(httpClient.get).mock.calls.find(([url]) => String(url).startsWith(`/billing/catalogs/${slug}?`))![0]);
    const [, start, end] = /fecha_inicial=(\d{4}-\d{2}-\d{2})&fecha_final=(\d{4}-\d{2}-\d{2})/.exec(first)!;
    expect((Date.parse(end) - Date.parse(start)) / 86_400_000).toBe(6);
    const pastStart = bogotaDay(-30);
    const pastEnd = bogotaDay(-2);
    const setDate = (label: RegExp, value: string) => {
      const input = within(form).getByLabelText(label) as HTMLInputElement & { _flatpickr: { setDate(v: string, t: boolean, f: string): void } };
      act(() => input._flatpickr.setDate(value, true, "Y-m-d"));
    };

    const calls = vi.mocked(httpClient.get).mock.calls.length;
    setDate(/Fecha inicial/, pastStart);
    setDate(/Fecha final/, bogotaDay(-40));
    fireEvent.click(within(form).getByRole("button", { name: "Consultar" }));
    expect(within(form).getByLabelText(/Fecha final/)).toHaveAccessibleDescription("La fecha final no puede ser anterior a la fecha inicial.");
    expect(httpClient.get).toHaveBeenCalledTimes(calls);

    setDate(/Fecha final/, pastEnd);
    fireEvent.click(within(form).getByRole("button", { name: "Consultar" }));
    await waitFor(() => expect(httpClient.get).toHaveBeenLastCalledWith(
      `/billing/catalogs/${slug}?limit=10&offset=0&fecha_inicial=${pastStart}&fecha_final=${pastEnd}`, { signal: expect.any(AbortSignal) },
    ));
  });

  it("admisiones: los estados filtran la consulta; los inactivos no se ofrecen", async () => {
    auth.roles = ["ADMINISTRADOR"];
    auth.permissions = [billingPermissions[0]];
    vi.mocked(httpClient.get).mockImplementation(async (url) => {
      if (String(url).startsWith("/billing/catalogs/estados-origen?")) return { items: [{ id: "11111111-1111-1111-1111-111111111111", nombre: "Radicado" }], total: 1, limit: 200, offset: 0 };
      if (String(url).startsWith("/billing/catalogs/estados-gestion?")) return { items: [{ id: "22222222-2222-2222-2222-222222222222", nombre: "En gestión", activo: true }, { id: "33333333-3333-3333-3333-333333333333", nombre: "Retirada", activo: false }], total: 2, limit: 200, offset: 0 };
      return { items: [], total: 0, limit: 10, offset: 0 };
    });
    mount("/facturacion/catalogos/admisiones");
    const form = await screen.findByRole("form", { name: "Periodo de consulta" });
    const user = userEvent.setup();
    const origin = within(form).getByRole("combobox", { name: "Estado de origen" });
    await waitFor(() => expect(origin).toBeEnabled());
    await user.click(origin);
    await user.click(await screen.findByRole("option", { name: "Radicado" }));
    const management = within(form).getByRole("combobox", { name: "Estado de gestión" });
    await waitFor(() => expect(management).toBeEnabled());
    await user.click(management);
    expect(screen.queryByRole("option", { name: "Retirada" })).not.toBeInTheDocument();
    await user.click(await screen.findByRole("option", { name: "En gestión" }));
    fireEvent.click(within(form).getByRole("button", { name: "Consultar" }));
    await waitFor(() => expect(httpClient.get).toHaveBeenLastCalledWith(
      expect.stringMatching(/^\/billing\/catalogs\/admisiones\?limit=10&offset=0&fecha_inicial=\d{4}-\d{2}-\d{2}&fecha_final=\d{4}-\d{2}-\d{2}&estado_origen=11111111-1111-1111-1111-111111111111&estado_gestion=22222222-2222-2222-2222-222222222222$/),
      { signal: expect.any(AbortSignal) },
    ));
  });

  it.each(["admisiones", "transacciones"])("%s: los calendarios deshabilitan los días futuros y la consulta de fechas futuras no se envía", async (slug) => {
    auth.roles = ["ADMINISTRADOR"];
    auth.permissions = [billingPermissions[0]];
    vi.mocked(httpClient.get).mockResolvedValue({ items: [], total: 0, limit: 10, offset: 0 });
    mount(`/facturacion/catalogos/${slug}`);
    const form = await screen.findByRole("form", { name: "Periodo de consulta" });
    const today = bogotaDay();
    const tomorrow = bogotaDay(1);
    for (const label of [/Fecha inicial/, /Fecha final/]) {
      fireEvent.click(within(form).getByLabelText(label));
      await waitFor(() => expect(screen.getAllByRole("gridcell").some(cell => cell.dataset.iso === today)).toBe(true));
      const cells = screen.getAllByRole("gridcell");
      expect(cells.find(cell => cell.dataset.iso === today)).toBeEnabled();
      const future = cells.find(cell => cell.dataset.iso === tomorrow);
      if (future) expect(future).toBeDisabled();
      fireEvent.keyDown(within(form).getByLabelText(label), { key: "Escape" });
      await waitFor(() => expect(screen.queryByLabelText("Calendario")).toBeNull());
    }
    const calls = vi.mocked(httpClient.get).mock.calls.length;
    const input = within(form).getByLabelText(/Fecha final/) as HTMLInputElement & { _flatpickr: { setDate(v: string, t: boolean, f: string): void } };
    act(() => input._flatpickr.setDate(bogotaDay(5), true, "Y-m-d"));
    fireEvent.click(within(form).getByRole("button", { name: "Consultar" }));
    expect(vi.mocked(httpClient.get).mock.calls.length).toBe(calls);
  });

  it("los demás catálogos no muestran el selector de período ni envían fechas", async () => {
    auth.roles = ["ADMINISTRADOR"];
    auth.permissions = [billingPermissions[0]];
    vi.mocked(httpClient.get).mockResolvedValue({ items: [], total: 0, limit: 10, offset: 0 });
    mount("/facturacion/catalogos/empresas");
    await screen.findByRole("table", { name: "Empresas" });
    expect(screen.queryByRole("form", { name: "Periodo de consulta" })).not.toBeInTheDocument();
    expect(String(vi.mocked(httpClient.get).mock.calls[0][0])).not.toContain("fecha_");
  });

  it("muestra fechas legibles en America/Bogota, valores monetarios y sin columna ID en admisiones", async () => {
    auth.roles = ["ADMINISTRADOR"];
    auth.permissions = [billingPermissions[0]];
    vi.mocked(httpClient.get).mockResolvedValue({
      items: [{
        id: "a1", id_origen: 10, numero_admision: "79307", fecha_admision: "2026-12-07T19:57:40.769413Z",
        numero_factura: null, empresa: "EPS Norte", tipo_documento: "CC", numero_documento: "1059984442",
        paciente: "Sari Alegria", estado_origen: "ABIERTO", estado_gestion: "Pendiente", valor_total: 1500000,
        fecha_sincronizacion: "2026-12-08T03:30:05Z",
        fecha_entrega_soportes: "2026-12-09T15:30:05Z", usuario_envio_soportes: "Ana Pérez",
      }],
      total: 1, limit: 25, offset: 0,
    });
    mount("/facturacion/catalogos/admisiones");
    const table = within(await screen.findByRole("table", { name: "Radicador Admisiones" }));
    expect(await table.findByRole("cell", { name: "07/12/2026 02:57:40 p. m." })).toBeVisible();
    expect(table.getByRole("cell", { name: "09/12/2026 10:30:05 a. m." })).toBeVisible();
    expect(table.getByRole("cell", { name: "Ana Pérez" })).toBeVisible();
    expect(table.queryByRole("columnheader", { name: "Fecha de sincronización" })).not.toBeInTheDocument();
    expect(table.queryByText("07/12/2026 10:30:05 p. m.")).not.toBeInTheDocument();
    const headers = table.getAllByRole("columnheader").map((header) => header.textContent);
    const invoice = headers.indexOf("Número de factura");
    expect(headers.slice(invoice, invoice + 3)).toEqual(["Número de factura", "Fecha entrega soportes", "Usuario envía soportes"]);
    expect(screen.getByRole("button", { name: "Exportar" })).toBeVisible();
    expect(table.getByRole("cell", { name: "1.500.000" })).toBeVisible();
    expect(table.getByRole("cell", { name: "—" })).toBeVisible();
    expect(table.queryByRole("columnheader", { name: "ID" })).not.toBeInTheDocument();
    expect(table.queryByText(/T19:57:40/)).not.toBeInTheDocument();
    for (const header of table.getAllByRole("columnheader")) {
      expect(header).toHaveClass("whitespace-nowrap");
      expect(header.className).toMatch(/min-w-/);
    }
    for (const cell of table.getAllByRole("cell")) expect(cell).toHaveClass("whitespace-nowrap");
  });
});

const settings = [
  ["perfil", "Perfil de usuario"],
  ["usuarios", "Usuarios"],
  ["permisos", "Permisos"],
  ["roles", "Roles"],
  ["cuotas-moderadoras", "Cuotas Moderadoras"],
];
describe("páginas protegidas", () => {
  it("no registra una página de detalle de usuario", () => {
    expect(JSON.stringify(routes, (key, value) => key === "element" ? undefined : value)).not.toContain("/configuracion/usuarios/:id");
  });
  it("permite Consumo de Laboratorio con su permiso existente", async () => {
    auth.permissions = ["statistics.administrative.lab_consumption.view"];
    mount("/estadistica/administrativa/consumo-laboratorio");
    expect(await screen.findByRole("heading", { name: "Consumo de Laboratorio" })).toBeVisible();
  });
  it.each([{ permissions: [] }, { permissions: ["statistics.administrative.general_consumption.view"] }])("oculta Consumo de Laboratorio sin permiso propio: $permissions", async ({ permissions }) => {
    auth.permissions = permissions;
    const router = mount("/estadistica/administrativa/consumo-laboratorio");
    expect(await screen.findByRole("heading", { name: "Inicio" })).toBeVisible();
    expect(router.state.location.pathname).toBe("/");
  });
  it("exige sesión para Consumo de Laboratorio", async () => {
    auth.status = "anonymous";
    auth.permissions = ["statistics.administrative.lab_consumption.view"];
    const router = mount("/estadistica/administrativa/consumo-laboratorio");
    expect(await screen.findByRole("button", { name: "Iniciar sesión" })).toBeVisible();
    expect(router.state.location.pathname).toBe("/signin");
  });
  it("permite Triaje con su permiso independiente", async () => {
    auth.permissions = ["statistics.reports.triage.view"];
    mount("/estadistica/informes/triaje");
    expect(await screen.findByRole("heading", { name: "Triaje" })).toBeVisible();
  });
  it.each([{ permissions: [] }, { permissions: ["statistics.reports.admissions.view"] }])("redirige Triaje sin su permiso: $permissions", async ({ permissions }) => {
    auth.permissions = permissions;
    const router = mount("/estadistica/informes/triaje");
    expect(await screen.findByRole("heading", { name: "Inicio" })).toBeVisible();
    expect(router.state.location.pathname).toBe("/");
    expect(router.state.historyAction).toBe("REPLACE");
  });
  it("exige sesión antes del permiso de Triaje", async () => {
    auth.status = "anonymous";
    auth.permissions = ["statistics.reports.triage.view"];
    const router = mount("/estadistica/informes/triaje");
    expect(await screen.findByRole("button", { name: "Iniciar sesión" })).toBeVisible();
    expect(router.state.location.pathname).toBe("/signin");
  });
  it("permite Signos Vitales con su permiso independiente", async () => {
    auth.permissions = ["statistics.reports.vital_signs.view"];
    mount("/estadistica/informes/signos-vitales");
    expect(await screen.findByRole("heading", { name: "Signos Vitales" })).toBeVisible();
  });
  it.each([{ permissions: [] }, { permissions: ["statistics.reports.detailed_invoices.view"] }])("redirige Signos Vitales sin su permiso: $permissions", async ({ permissions }) => {
    auth.permissions = permissions;
    const router = mount("/estadistica/informes/signos-vitales");
    expect(await screen.findByRole("heading", { name: "Inicio" })).toBeVisible();
    expect(router.state.location.pathname).toBe("/");
    expect(router.state.historyAction).toBe("REPLACE");
  });
  it("permite Admisiones con su permiso independiente", async () => {
    auth.permissions = ["statistics.reports.admissions.view"];
    mount("/estadistica/informes/admisiones");
    expect(await screen.findByRole("heading", { name: "Admisiones" })).toBeVisible();
  });
  it("redirige Admisiones sin su permiso", async () => {
    auth.permissions = ["statistics.reports.vital_signs.view"];
    const router = mount("/estadistica/informes/admisiones");
    expect(await screen.findByRole("heading", { name: "Inicio" })).toBeVisible();
    expect(router.state.location.pathname).toBe("/");
  });
  it("exige sesión antes del permiso de Signos Vitales", async () => {
    auth.status = "anonymous";
    auth.permissions = ["statistics.reports.vital_signs.view"];
    const router = mount("/estadistica/informes/signos-vitales");
    expect(await screen.findByRole("button", { name: "Iniciar sesión" })).toBeVisible();
    expect(router.state.location.pathname).toBe("/signin");
  });
  it("permite Facturas Detalladas únicamente con su permiso efectivo", async () => {
    auth.permissions = ["statistics.reports.detailed_invoices.view"];
    mount("/estadistica/informes/facturas-detalladas");
    expect(
      await screen.findByRole("heading", { name: "Facturas Detalladas" }),
    ).toBeVisible();
  });
  it("redirige Facturas Detalladas sin permiso a Inicio", async () => {
    auth.permissions = ["identity.users.view"];
    const router = mount("/estadistica/informes/facturas-detalladas");
    expect(
      await screen.findByRole("heading", { name: "Inicio" }),
    ).toBeVisible();
    expect(router.state.location.pathname).toBe("/");
    expect(router.state.historyAction).toBe("REPLACE");
  });
  it("protege Facturas Detalladas con sesión antes del permiso", async () => {
    auth.status = "anonymous";
    auth.permissions = ["statistics.reports.detailed_invoices.view"];
    const router = mount("/estadistica/informes/facturas-detalladas");
    expect(
      await screen.findByRole("button", { name: "Iniciar sesión" }),
    ).toBeVisible();
    expect(router.state.location.pathname).toBe("/signin");
  });
  it("conserva Inicio y su marcador", async () => {
    mount("/");
    expect(
      await screen.findByRole("heading", { name: "Inicio" }),
    ).toBeVisible();
    expect(screen.getByText("Página en blanco")).toBeVisible();
  });
  it("perfil disponible para cualquier usuario autenticado", async () => {
    mount("/configuracion/perfil");
    expect(
      await screen.findByRole("heading", { name: "Perfil de usuario" }),
    ).toBeVisible();
  });
  it.each(settings)(
    "permiso view permite /configuracion/%s",
    async (path, title) => {
      const resource = {
        usuarios: "users",
        permisos: "permissions",
        roles: "roles",
      }[path];
      auth.permissions = path === "cuotas-moderadoras" ? ["statistics.administrative.moderator_fees.view"] : resource ? [`identity.${resource}.view`] : [];
      auth.roles = path === "permisos" ? ["ADMINISTRADOR"] : [];
      mount(`/configuracion/${path}`);
      expect(await screen.findByRole("heading", { name: title })).toBeVisible();
    },
  );
  it("el catálogo de permisos redirige a Inicio si tiene el permiso pero no el rol ADMINISTRADOR", async () => {
    auth.permissions = ["identity.permissions.view"];
    auth.roles = ["COOR_FACTURACION"];
    const router = mount("/configuracion/permisos");
    expect(await screen.findByRole("heading", { name: "Inicio" })).toBeVisible();
    expect(router.state.location.pathname).toBe("/");
  });
  it.each(["usuarios", "permisos", "roles", "cuotas-moderadoras"])(
    "sin view redirige desde %s a Inicio aunque tenga delete o manage",
    async (path) => {
      auth.permissions = [
        "identity.users.delete",
        "identity.roles.delete",
        "identity.permissions.delete",
        "statistics.administrative.moderator_fees.manage",
      ];
      const router = mount(`/configuracion/${path}`);
      expect(
        await screen.findByRole("heading", { name: "Inicio" }),
      ).toBeVisible();
      expect(router.state.location.pathname).toBe("/");
      expect(router.state.historyAction).toBe("REPLACE");
    },
  );
  it.each(settings)(
    "protege %s sin conservar un destino de retorno",
    async (path) => {
      auth.status = "anonymous";
      const destination = `/configuracion/${path}?pagina=2#datos`;
      const router = mount(destination);
      expect(
        await screen.findByRole("button", { name: "Iniciar sesión" }),
      ).toBeVisible();
      expect(router.state.location.pathname).toBe("/signin");
      expect(router.state.location.state).toBeNull();
    },
  );
  it("mantiene el estado de carga y no expone páginas protegidas", () => {
    auth.status = "loading";
    mount("/configuracion/usuarios");
    expect(screen.getByRole("status")).toHaveTextContent("Cargando sesión…");
    expect(
      screen.queryByRole("heading", { name: "Usuarios" }),
    ).not.toBeInTheDocument();
  });
  it("conserva redirección de visitante autenticado desde signin", async () => {
    const router = mount("/signin");
    expect(
      await screen.findByRole("heading", { name: "Inicio" }),
    ).toBeVisible();
    expect(router.state.location.pathname).toBe("/");
  });
});
