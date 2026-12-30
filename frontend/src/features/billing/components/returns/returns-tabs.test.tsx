// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { createRealtimeBus } from "@/features/realtime/realtime-bus";
import { RealtimeContext } from "@/features/realtime/use-realtime";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useNavigate } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/shared/toast/toast-provider";
import ReturnsPage from "../../pages/returns-page";
import * as api from "../../api/returns-api";

let permissions: string[] = [];
let roles: string[] = [];
vi.mock("@/features/auth/use-auth", () => ({ useAuth: () => ({ roles, user: { id: "coord" }, hasPermission: (p: string) => permissions.includes(p) }) }));
vi.mock("../../api/returns-api", async (importOriginal) => ({ ...await importOriginal<typeof api>(), listReturns: vi.fn(), getReturnCounts: vi.fn(), listReturnAdvisors: vi.fn(), getReturn: vi.fn(), listAssignableAdvisors: vi.fn(), reassignReturn: vi.fn(), acceptReturn: vi.fn(), closeReturn: vi.fn() }));
vi.mock("../returns/auxiliar-create-dialog", () => ({ AuxiliarCreateDialog: ({ open, onCreated }: { open: boolean; onCreated: () => void }) => open ? <button onClick={onCreated}>Confirmar creación simulada</button> : null }));
const create = "facturacion.devoluciones.crear", correct = "facturacion.devoluciones.corregir";
beforeEach(() => {
  sessionStorage.clear(); roles = [];
  vi.mocked(api.listReturns).mockResolvedValue({ items: [], total: 0, limit: 10, offset: 0 });
  vi.mocked(api.getReturnCounts).mockResolvedValue({ creadas: 12, mias: 7, gestionadas: 4 });
  vi.mocked(api.listReturnAdvisors).mockResolvedValue([{ id: "a1", nombre: "Advisor One" }]);
});
afterEach(() => { cleanup(); vi.resetAllMocks(); vi.useRealTimers(); });
it("coalesces return events into one refresh of counts and every mounted list", async () => {
  vi.useFakeTimers(); permissions = [create]; const bus = createRealtimeBus();
  render(<MemoryRouter><RealtimeContext.Provider value={{ status: "online", subscribe: bus.subscribe }}><ToastProvider><ReturnsPage /></ToastProvider></RealtimeContext.Provider></MemoryRouter>);
  await act(() => vi.advanceTimersByTimeAsync(500));
  const lists = vi.mocked(api.listReturns).mock.calls.length;
  const counts = vi.mocked(api.getReturnCounts).mock.calls.length;
  act(() => { bus.emit({ type: "return.created", data: {} }); bus.emit({ type: "return.updated", data: {} }); });
  await act(() => vi.advanceTimersByTimeAsync(299)); expect(api.getReturnCounts).toHaveBeenCalledTimes(counts);
  await act(() => vi.advanceTimersByTimeAsync(501));
  expect(api.getReturnCounts).toHaveBeenCalledTimes(counts + 1);
  expect(api.listReturns).toHaveBeenCalledTimes(lists + 3);
});
it("resets the created list from page two to page one after successful creation", async () => {
  permissions = [create]; const user = userEvent.setup();
  vi.mocked(api.listReturns).mockResolvedValue({ items: [], total: 25, limit: 10, offset: 0 });
  mount();
  await user.click(await screen.findByRole("button", { name: "Página 2" }));
  await waitFor(() => expect(api.listReturns).toHaveBeenCalledWith(expect.objectContaining({ vista: "creadas", offset: 10 }), expect.any(AbortSignal)));
  await user.click(screen.getByRole("button", { name: "Crear devolución" }));
  const before = vi.mocked(api.listReturns).mock.calls.length;
  await user.click(screen.getByRole("button", { name: "Confirmar creación simulada" }));
  await waitFor(() => expect(vi.mocked(api.listReturns).mock.calls.slice(before).some(([filter]) => filter.vista === "creadas" && filter.offset === 0)).toBe(true));
  expect(screen.getByRole("button", { name: "Página 1" })).toHaveAttribute("aria-current", "page");
});
it("refreshes edits without resetting the applied filter or page", async () => {
  permissions = [create]; const user = userEvent.setup();
  const row = {es_propia:false,id:"d1",tipo_registro:"ADMISION" as const,id_registro:"r1",ciclo:1,estado:"PENDIENTE" as const,motivo_general:"Original",fecha_creacion:"2026-12-01",fecha_reenvio:null,numero:"123",numero_factura:null,empresa:"EPS",paciente:"Patient",numero_documento:"1",asignado_a:"Advisor",creada_por:"Aux"};
  vi.mocked(api.getReturn).mockResolvedValue({...row,motivo:null,id_anterior:null,resultado_revision:null,documentos:[],eventos:[]});
  vi.mocked(api.listReturns).mockResolvedValue({items:[row],total:25,limit:10,offset:0});
  mount();
  await user.type(within(screen.getByRole("tabpanel")).getByLabelText("Número de admisión o transacción"), "123");
  await user.click(screen.getByRole("button", {name:/^Consultar$/}));
  await user.click(await screen.findByRole("button", {name:"Página 2"}));
  await waitFor(() => expect(api.listReturns).toHaveBeenCalledWith(expect.objectContaining({vista:"creadas",numero:"123",offset:10}),expect.any(AbortSignal)));
  await user.click(await screen.findByRole("button", {name:"Editar devolución admisión 123"}));
  vi.mocked(api.listReturns).mockResolvedValue({items:[{...row,motivo_general:"Actualizado",asignado_a:"Otra asesora"}],total:25,limit:10,offset:10});
  const calls = vi.mocked(api.listReturns).mock.calls.length;
  await user.click(screen.getByRole("button", {name:"Confirmar creación simulada"}));
  await waitFor(() => expect(vi.mocked(api.listReturns).mock.calls.slice(calls).filter(([f]) => f.vista === "creadas")).toEqual([[expect.objectContaining({numero:"123",offset:10}),expect.any(AbortSignal)]]));
  expect(await within(screen.getByRole("tabpanel")).findByText("Actualizado")).toBeVisible();
  expect(within(screen.getByRole("tabpanel")).getByText("Otra asesora")).toBeVisible();
  expect(screen.getByRole("button", {name:"Página 2"})).toHaveAttribute("aria-current","page");
  expect(api.getReturnCounts).toHaveBeenCalledTimes(2);
});

it("reacts to detail search changes while mounted and selects the advisor tab", async () => {
  permissions = [correct]; const user = userEvent.setup();
  vi.mocked(api.getReturn).mockImplementation(() => new Promise(() => {}));
  function Navigation() { const navigate = useNavigate(); return <><button onClick={() => void navigate("?detalle=first")}>Primera</button><button onClick={() => void navigate("?detalle=second")}>Segunda</button></>; }
  render(<MemoryRouter><ToastProvider><Navigation /><ReturnsPage /></ToastProvider></MemoryRouter>);
  await user.click(screen.getByRole("tab", { name: /Resueltas/ }));
  await user.click(screen.getByRole("button", { name: "Primera" }));
  await waitFor(() => expect(api.getReturn).toHaveBeenCalledWith("first"));
  expect(screen.getByRole("tab", { name: /Mis devoluciones/, hidden: true })).toHaveAttribute("aria-selected", "true");
  // Close the loading detail before emulating the next bell navigation.
  await user.click(screen.getByRole("button", { name: /Cerrar/ }));
  await user.click(screen.getByRole("button", { name: "Segunda" }));
  await waitFor(() => expect(api.getReturn).toHaveBeenCalledWith("second"));
});
it("permits preauditar-only users to see three final tabs", async () => {
 permissions = ["facturacion.devoluciones.preauditar"]; mount();
 expect(screen.getAllByRole("tab").map(t => t.textContent?.replace(/ [—\d]+$/, ""))).toEqual(["Devoluciones creadas", "Mis devoluciones", "Resueltas"]);
});
it("permits gestionar-only users to read three final tabs without management actions", async () => {
  permissions = ["facturacion.devoluciones.gestionar"];
  const user = userEvent.setup();
  const row = { es_propia: false, id: "d1", tipo_registro: "ADMISION" as const, id_registro: "r1", ciclo: 1, estado: "REENVIADA" as const, motivo_general: "Unreadable", fecha_creacion: "2026-12-01", fecha_reenvio: null, numero: "123", numero_factura: null, empresa: "EPS", paciente: "Patient", numero_documento: "1", asignado_a: "Advisor", creada_por: "Aux" };
  vi.mocked(api.listReturns).mockResolvedValue({ items: [row], total: 1, limit: 10, offset: 0 });
  vi.mocked(api.getReturn).mockResolvedValue({ ...row, motivo: null, id_anterior: null, resultado_revision: null, documentos: [], eventos: [] });
  mount();
  expect(screen.getAllByRole("tab").map(t => t.textContent?.replace(/ [—\d]+$/, ""))).toEqual(["Devoluciones creadas", "Mis devoluciones", "Resueltas"]);
  expect(screen.queryByRole("button", { name: "Crear devolución" })).toBeNull();
  expect(screen.queryByRole("button", { name: /Revisar devolución/ })).toBeNull();
  await user.click(await screen.findByRole("button", { name: "Consultar detalle admisión 123" }));
  expect(await screen.findByRole("button", { name: "Aceptar corrección" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Nueva devolución" })).toBeDisabled();
  expect(api.acceptReturn).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: /Cerrar$/ }));
  await user.click(screen.getByRole("tab", { name: /Mis devoluciones/ }));
  expect(screen.queryByRole("button", { name: /Gestionar admisión/ })).toBeNull();
});
it("shows a confirmed creation in the Facturador own panel and refetches counts", async () => {
 permissions = [create]; const user = userEvent.setup(); mount();
 await waitFor(() => expect(api.listReturns).toHaveBeenCalledTimes(3));
 await user.click(screen.getByRole("button", {name:"Crear devolución"}));
 const row = {es_propia:true,id:"new",tipo_registro:"ADMISION" as const,id_registro:"r1",ciclo:1,estado:"PENDIENTE" as const,motivo_general:"New confirmed return",fecha_creacion:"2026-12-01",fecha_reenvio:null,numero:"10010",numero_factura:null,empresa:"EPS",paciente:"Patient",numero_documento:"1",asignado_a:null,creada_por:"Facturador"};
 vi.mocked(api.listReturns).mockImplementation(async filters => ({items:filters.vista === "mias" ? [row] : [],total:filters.vista === "mias" ? 1 : 0,limit:10,offset:0}));
 await user.click(screen.getByRole("button", {name:"Confirmar creación simulada"}));
 await waitFor(() => expect(api.getReturnCounts).toHaveBeenCalledTimes(2));
 await user.click(screen.getByRole("tab", {name:/Mis devoluciones/}));
 expect(await within(screen.getByRole("tabpanel")).findByText("New confirmed return")).toBeVisible();
 expect(api.listReturns).toHaveBeenCalledTimes(6);
});
function mount() { render(<MemoryRouter><ToastProvider><ReturnsPage /></ToastProvider></MemoryRouter>); }
it.each([[[create]], [[correct]], [[create, correct]]])("shows only authorized tabs for %j", async (grants) => {
  permissions = grants;
  mount();
  await waitFor(() => expect(screen.getAllByRole("tab")).toHaveLength(permissions.includes(create) ? 3 : 2));
  if (permissions.includes(create)) expect(await screen.findByRole("tab", { name: /Devoluciones creadas 12/ })).toBeVisible();
  else expect(screen.queryByRole("tab", { name: /Devoluciones creadas/ })).toBeNull();
  if (permissions.includes(correct) || permissions.includes(create)) expect(await screen.findByRole("tab", { name: /Mis devoluciones 7/ })).toBeVisible();
  else expect(screen.queryByRole("tab", { name: /Mis devoluciones/ })).toBeNull();
  await waitFor(() => expect(api.listReturns).toHaveBeenCalled());
  expect(vi.mocked(api.listReturns).mock.calls.every(([filters]) => filters.limit === 10)).toBe(true);
  if (!permissions.includes(create)) expect(api.listReturnAdvisors).not.toHaveBeenCalled();
});
it.each(["REENVIADA"] as const)("refreshes counters and all lists after reviewing %s", async estado => {
  permissions = [create]; const user = userEvent.setup();
  const row = { es_propia: false, id: "d1", tipo_registro: "ADMISION" as const, id_registro: "r1", ciclo: 1, estado, motivo_general: "Unreadable", fecha_creacion: "2026-12-01", fecha_reenvio: null, numero: "123", numero_factura: null, empresa: "EPS", paciente: "Patient", numero_documento: "1", asignado_a: "Advisor", creada_por: "Aux" };
  vi.mocked(api.listReturns).mockResolvedValue({ items: [row], total: 1, limit: 10, offset: 0 });
  vi.mocked(api.getReturn).mockResolvedValue({ ...row, motivos: [{ id: "m1", nombre: "Documento ilegible" }], observacion: "Revisar el registro", soportes: [], tipos_faltantes: [], motivo: null, id_anterior: null, resultado_revision: null, documentos: [], eventos: [] });
  vi.mocked(api.acceptReturn).mockResolvedValue({ id: "d1", estado: "ACEPTADA" });
  mount();
  await user.click(await screen.findByRole("button", { name: "Consultar detalle admisión 123" }));
  expect(await screen.findByText("Revisar el registro")).toBeVisible();
  expect(screen.getByText("Documento ilegible")).toBeVisible();
  await user.click(await screen.findByRole("button", { name: "Aceptar corrección" }));
  await waitFor(() => expect(api.getReturnCounts).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(api.listReturns).toHaveBeenCalledTimes(6));
});
it("keeps draft and applied filters independently without fetching on tab switches; admin filters by advisor", async () => {
  permissions = [create, correct]; const user = userEvent.setup(); mount();
  await waitFor(() => expect(api.listReturns).toHaveBeenCalledTimes(3));
  await user.type(within(screen.getByRole("tabpanel")).getByLabelText("Número de admisión o transacción"), "123");
  await user.click(screen.getByRole("button", { name: /^Consultar$/ }));
  await waitFor(() => expect(api.listReturns).toHaveBeenCalledWith(expect.objectContaining({ vista: "creadas", numero: "123" }), expect.any(AbortSignal)));
  const calls = vi.mocked(api.listReturns).mock.calls.length;
  await user.click(screen.getByRole("tab", { name: /Mis devoluciones/ }));
  expect(within(screen.getByRole("tabpanel")).getByLabelText("Número de admisión o transacción")).toHaveValue("");
  await user.click(screen.getByRole("combobox", { name: "Asesor responsable" }));
  await user.click(await screen.findByRole("option", { name: "Advisor One" }));
  await user.click(screen.getByRole("button", { name: /^Consultar$/ }));
  await waitFor(() => expect(api.listReturns).toHaveBeenCalledWith(expect.objectContaining({ vista: "mias", asesor: "a1" }), expect.any(AbortSignal)));
  await user.click(screen.getByRole("tab", { name: /Devoluciones creadas/ }));
  expect(within(screen.getByRole("tabpanel")).getByLabelText("Número de admisión o transacción")).toHaveValue("123");
  expect(api.listReturns).toHaveBeenCalledTimes(calls + 1);
});

it("uses separate query filters and results in every mounted tab", async () => {
  permissions = [create, correct]; const user = userEvent.setup(); mount();
  await waitFor(() => expect(api.listReturns).toHaveBeenCalledTimes(3));
  for (const name of [/Devoluciones creadas/, /Mis devoluciones/, /Resueltas/]) {
    await user.click(screen.getByRole("tab", { name }));
    const panel = within(screen.getByRole("tabpanel"));
    const filters = panel.getByRole("form", { name: "Filtros de consulta" });
    expect(within(filters).getByLabelText("Fecha inicial")).toBeVisible();
    expect(within(filters).getByLabelText("Fecha final")).toBeVisible();
    expect(within(filters).getByLabelText("Tipo de registro")).toBeVisible();
    expect(within(filters).getByLabelText("Número de admisión o transacción")).toBeVisible();
    expect(within(filters).getByLabelText("Estado de devolución")).toBeVisible();
    expect(within(filters).queryByLabelText("Empresa / EPS")).toBeNull();
    expect(within(filters).getByLabelText("Número de admisión o transacción")).toHaveAttribute("autocomplete", "off");
    expect(within(filters).queryByLabelText("Asesor responsable") !== null).toBe(true);
    expect(within(filters).getByRole("button", { name: /^Consultar$/ })).toBeVisible();
    expect(within(filters).getByRole("button", { name: "Limpiar" })).toBeVisible();
    expect(panel.getAllByRole("heading", { level: 2 }).map(h => h.textContent)).toEqual(["Filtros de consulta", "Resultados"]);
    expect(panel.getByRole("heading", { name: "Filtros de consulta" })).toBeVisible();
    expect(panel.getByRole("heading", { name: "Resultados" })).toBeVisible();
    expect(panel.getByRole("table", { name: "Resultados" })).toBeVisible();
    expect(within(filters).queryByRole("table")).toBeNull();
    expect(panel.queryByText(/Desde|Hasta/)).toBeNull();
    expect(panel.getByRole("combobox", { name: "Registros por página" })).toHaveTextContent("10 registros");
    if (name.source.includes("creadas")) {
      expect(within(filters).queryByRole("button", { name: "Crear devolución" })).toBeNull();
      expect(panel.getByRole("button", { name: "Crear devolución" })).toBeVisible();
    }
  }
  expect(api.listReturns).toHaveBeenCalledTimes(3);
});

it("keeps Facturador own list read-only and own review disabled", async () => {
 permissions = [create, "facturacion.devoluciones.preauditar"];
 const row = { es_propia: true, id: "own", tipo_registro: "ADMISION" as const, id_registro:"r", ciclo:1, estado:"PENDIENTE" as const, estado_revision:"PENDIENTE_REVISION" as const, motivo_general:"Own", fecha_creacion:"2026-01-01", fecha_reenvio:null, numero:"555", numero_factura:null, empresa:"EPS", paciente:"Patient", numero_documento:"1", asignado_a:null, creada_por:"Someone" };
 vi.mocked(api.listReturns).mockResolvedValue({items:[row],total:1,limit:10,offset:0});
 vi.mocked(api.getReturn).mockResolvedValue({...row,motivo:null,id_anterior:null,resultado_revision:null,documentos:[],eventos:[]});
 mount();
 expect(await screen.findByRole("button",{name:"Revisar devolución admisión 555"})).toBeDisabled();
 await userEvent.setup().click(screen.getByRole("tab",{name:/Mis devoluciones/}));
 expect(screen.queryByRole("button",{name:/Gestionar admisión/})).toBeNull();
});
it("explains an empty table caused by applied filters while the tab counter is not zero", async () => {
  permissions = [create]; const user = userEvent.setup();
  mount();
  expect(await within(await screen.findByRole("tabpanel")).findByText("No hay registros")).toBeVisible();
  await user.type(within(screen.getByRole("tabpanel")).getByLabelText("Número de admisión o transacción"), "999");
  await user.click(screen.getByRole("button", { name: /^Consultar$/ }));
  expect(await screen.findByText("No hay registros con los filtros aplicados")).toBeVisible();
  expect(screen.getByRole("tab", { name: /Mis devoluciones/ })).toHaveTextContent("7");
});

it("shows cancelled returns and advisor filtering in Resueltas for auxiliar-only users", async () => {
 permissions = [create];
 const row = {es_propia:false,id:"cancelled",tipo_registro:"ADMISION" as const,id_registro:"r1",ciclo:1,estado:"CANCELADA" as const,estado_revision:"CANCELADA" as const,motivo_general:"Cancelled return",fecha_creacion:"2026-01-01",fecha_reenvio:null,numero:"10010",numero_factura:null,empresa:"EPS",paciente:"Patient",numero_documento:"1",asignado_a:null};
 vi.mocked(api.listReturns).mockResolvedValue({items:[row],total:1,limit:10,offset:0});
 vi.mocked(api.getReturn).mockResolvedValue({...row,motivo:null,id_anterior:null,resultado_revision:null,documentos:[],eventos:[]});
 mount();
 const user = userEvent.setup();
 expect(screen.queryByRole("tab",{name:/Historial/})).toBeNull();
 await user.click(screen.getByRole("tab",{name:/Resueltas/}));
 const panel = within(screen.getByRole("tabpanel"));
 expect((await panel.findAllByText("Cancelada")).length).toBeGreaterThan(0);
 expect(panel.queryByText("Cerrada")).toBeNull();
 await user.click(panel.getByRole("combobox",{name:"Asesor responsable"}));
 await user.click(await screen.findByRole("option",{name:"Advisor One"}));
 await user.click(panel.getByRole("button",{name:/^Consultar$/}));
 await waitFor(() => expect(api.listReturns).toHaveBeenCalledWith(expect.objectContaining({vista:"gestionadas",asesor:"a1"}),expect.any(AbortSignal)));
});

it("gives the advisor coordinator the team views, and manages only their own returns", async () => {
  permissions = [correct]; roles = ["COOR_ASESORES"]; const user = userEvent.setup();
  const other = { id: "d1", estado: "PENDIENTE", ciclo: 1, numero: "123", id_asignado: "aux", motivos: [], documentos: [], eventos: [] } as never;
  vi.mocked(api.getReturn).mockResolvedValue(other);
  render(<MemoryRouter initialEntries={["/?detalle=d1"]}><ToastProvider><ReturnsPage /></ToastProvider></MemoryRouter>);
  expect(await screen.findByText("Información del registro")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Gestionar en Envío de Soportes" })).toBeNull();
  await user.keyboard("{Escape}");
  expect(screen.getAllByRole("tab").map(tab => tab.textContent)).toEqual(["Devoluciones creadas 12", "Mis devoluciones 7", "Resueltas 4"]);
  expect(screen.getByRole("tab", { name: /Mis devoluciones/ })).toHaveAttribute("aria-selected", "true");
  expect(screen.queryByRole("button", { name: "Crear devolución" })).toBeNull();
  expect(api.listReturnAdvisors).toHaveBeenCalled();
});

it("turns «Asesor asignado» into a selector that persists the reassignment only when allowed", async () => {
  permissions = [correct, "facturacion.devoluciones.reasignar"]; roles = ["COOR_ASESORES"]; const user = userEvent.setup();
  vi.mocked(api.getReturn).mockResolvedValue({ id: "d1", estado: "PENDIENTE", ciclo: 1, numero: "123", id_asignado: "aux", asignado_a: "Aux Uno", creada_por: "Facturador Uno", puede_reasignar: true, motivos: [], documentos: [], eventos: [] } as never);
  vi.mocked(api.listAssignableAdvisors).mockResolvedValue([{ id: "aux", nombre: "Aux Uno" }, { id: "aux2", nombre: "Aux Dos" }]);
  vi.mocked(api.reassignReturn).mockResolvedValue({ visible: true });
  render(<MemoryRouter initialEntries={["/?detalle=d1"]}><ToastProvider><ReturnsPage /></ToastProvider></MemoryRouter>);
  const save = await screen.findByRole("button", { name: "Reasignar asesor" });
  expect(save).toBeDisabled();
  expect(screen.queryByText("Facturador Uno")).toBeNull();
  await user.click(screen.getByRole("combobox", { name: "Asesor asignado" }));
  await user.clear(screen.getByRole("combobox", { name: "Asesor asignado" }));
  await user.click(await screen.findByRole("option", { name: "Aux Dos" }));
  await user.click(save);
  await waitFor(() => expect(api.reassignReturn).toHaveBeenCalledWith("d1", "aux2"));
});

it("hides the creator and the traceability from the advisor coordinator", async () => {
  permissions = [correct, "facturacion.devoluciones.trazabilidad"]; roles = ["COOR_ASESORES"];
  const row = { id: "d1", estado: "ACEPTADA", ciclo: 1, numero: "123", tipo_registro: "ADMISION", id_asignado: "aux", creada_por: "Facturador Uno", fecha_creacion: "2026-12-01T10:00:00Z", fecha_reenvio: null, motivos: [], documentos: [], es_propia: false,
    eventos: [{ id: "e1", accion: "APROBADA", usuario: "Coordinadora Dos", fecha: "2026-12-02T10:00:00Z", detalle: null }] };
  vi.mocked(api.getReturn).mockResolvedValue(row as never);
  vi.mocked(api.listReturns).mockResolvedValue({ items: [row] as never, total: 1, limit: 10, offset: 0 });
  render(<MemoryRouter initialEntries={["/?detalle=d1"]}><ToastProvider><ReturnsPage /></ToastProvider></MemoryRouter>);
  expect(await screen.findByRole("region", { name: "Información del registro" })).not.toHaveTextContent("Usuario que realizó la devolución");
  expect(screen.queryByRole("region", { name: "Información del creador" })).toBeNull();
  expect(screen.queryByRole("region", { name: "Trazabilidad del proceso" })).toBeNull();
  expect(screen.queryByText("Auxiliar que registró")).toBeNull();
  expect(screen.queryByText("Facturador Uno")).toBeNull();
});
