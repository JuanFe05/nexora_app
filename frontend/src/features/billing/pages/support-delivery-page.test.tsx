// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HelmetProvider } from "react-helmet-async";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/shared/toast/toast-provider";
import { ApiError } from "@/lib/http/api-error";
import { MemoryRouter } from "react-router";
import * as returnsApi from "../api/returns-api";
import * as api from "../api/supports-api";
import type { SupportRecord } from "../support-types";
import { SupportRecordCard } from "../components/support-record-card";
import type { ReturnDetail } from "../return-types";
import { SupportSearchCard } from "../components/support-search-card";
import SupportDeliveryPage from "./support-delivery-page";
import { createRealtimeBus } from "../../realtime/realtime-bus";
import { RealtimeContext } from "../../realtime/use-realtime";

it("refetches only its own record without clearing selected files", async () => {
 const bus = createRealtimeBus(), user = userEvent.setup();
 render(<MemoryRouter><RealtimeContext.Provider value={{status:"online",subscribe:bus.subscribe}}><HelmetProvider><ToastProvider><SupportDeliveryPage /></ToastProvider></HelmetProvider></RealtimeContext.Provider></MemoryRouter>);
 await search(user); await screen.findByLabelText("Seleccionar PDF para HEV");
 await user.upload(screen.getByLabelText("Seleccionar PDF para HEV"), pdf());
 act(() => {bus.emit({type:"support.delivered",data:{tipo_registro:"TRANSACCION",id_registro:"r1"}});bus.emit({type:"radicador.changed",data:{tipo_registro:"ADMISION",id_registro:"other"}});});
 await act(async () => {await new Promise(resolve => setTimeout(resolve,350));}); expect(api.getSupportRecord).not.toHaveBeenCalled();
 act(() => {bus.emit({type:"support.delivered",data:{tipo_registro:"ADMISION",id_registro:"r1"}});bus.emit({type:"radicador.changed",data:{tipo_registro:"ADMISION",id_registro:"r1"}});});
 await waitFor(() => expect(api.getSupportRecord).toHaveBeenCalledExactlyOnceWith("admision","r1"));
 expect(screen.getAllByText("hev.pdf").length).toBeGreaterThan(0);
});

it("ignores own-record events while an upload run is busy", async () => {
 const bus = createRealtimeBus(), user = userEvent.setup();
 vi.mocked(api.getSupportRecord).mockResolvedValue(record);
 vi.mocked(api.uploadSupport).mockImplementation(() => new Promise(() => {}));
 render(<MemoryRouter><RealtimeContext.Provider value={{status:"online",subscribe:bus.subscribe}}><HelmetProvider><ToastProvider><SupportDeliveryPage /></ToastProvider></HelmetProvider></RealtimeContext.Provider></MemoryRouter>);
 await search(user); await screen.findByLabelText("Seleccionar PDF para HEV");
 await user.upload(screen.getByLabelText("Seleccionar PDF para HEV"),pdf()); await attachMandatory(user);
 await user.click(screen.getByRole("button",{name:"Enviar soportes"}));
 await user.click(within(await screen.findByRole("dialog")).getByRole("button",{name:"Enviar soportes"}));
 await waitFor(() => expect(api.uploadSupport).toHaveBeenCalledTimes(1));
 const calls = vi.mocked(api.getSupportRecord).mock.calls.length;
 act(() => {bus.emit({type:"support.delivered",data:{tipo_registro:"ADMISION",id_registro:"r1"}});bus.emit({type:"radicador.changed",data:{tipo_registro:"ADMISION",id_registro:"r1"}});});
 await act(async () => {await new Promise(resolve => setTimeout(resolve,350));});
 expect(api.getSupportRecord).toHaveBeenCalledTimes(calls);
});

const { hasPermission } = vi.hoisted(() => ({ hasPermission: vi.fn() }));
vi.mock("@/features/auth/use-auth", () => ({ useAuth: () => ({ hasPermission, user: { id: "assignee" } }) }));
vi.mock("../api/supports-api");
vi.mock("../api/returns-api");

const record: SupportRecord = {
  id: "r1", tipo: "admision", numero: "79307", fecha: "2026-12-01T13:00:00Z", numero_factura: null, empresa: "EPS Norte",
  tipo_documento: "CC", numero_documento: "1059984442", paciente: "Sari Alegria", estado_origen: "ABIERTO",
  estado_gestion: "Pendiente", fecha_entrega_soportes: null, usuario_envia: null, elegible: true, motivo_no_elegible: null,
  limite_bytes: 5 * 1024 * 1024, soportes: [],
};
const pdf = (tag = "a", name = "hev.pdf") => new File([`%PDF-1.4 ${tag}\n%%EOF\n`], name, { type: "application/pdf" });

function mount(entry = "/facturacion/envio-soportes") {
  return render(<MemoryRouter initialEntries={[entry]}><HelmetProvider><ToastProvider><SupportDeliveryPage /></ToastProvider></HelmetProvider></MemoryRouter>);
}

async function search(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("combobox", { name: "Tipo de registro" }));
  await user.click(await screen.findByRole("option", { name: "Admisión" }));
  await user.type(screen.getByLabelText("Número de admisión o transacción"), "79307");
  await user.click(screen.getByRole("button", { name: "Consultar" }));
}

async function attachMandatory(user: ReturnType<typeof userEvent.setup>) {
  await user.upload(screen.getByLabelText("Seleccionar PDF para LDP"), pdf("l", "ldp.pdf"));
  await user.upload(screen.getByLabelText("Seleccionar PDF para CRC"), pdf("c", "crc.pdf"));
}

beforeEach(() => {
  hasPermission.mockReturnValue(true);
  vi.mocked(api.searchSupportRecord).mockResolvedValue(record);
  vi.mocked(api.getSupportRecord).mockImplementation(async () => {
    const supports = await Promise.all(vi.mocked(api.uploadSupport).mock.calls.map(async (call, index) => {
      try {
        const result = await vi.mocked(api.uploadSupport).mock.results[index]?.value;
        return result ? { id: result.id, tipo_soporte: call[2], consecutivo: 1, nombre_archivo: result.nombre_archivo, tamano_bytes: 30, fecha_envio: null, usuario_envia: null } : null;
      } catch { return null; }
    }));
    return { ...record, soportes: supports.filter(s => s !== null) };
  });
});
afterEach(() => { cleanup(); vi.resetAllMocks(); });

it("autoloads return context without manual search and requires the complete set again and shows no previous file as received", async () => {
  hasPermission.mockImplementation(permission => permission === "facturacion.devoluciones.corregir");
  vi.mocked(returnsApi.getReturn).mockResolvedValue({ ...record, id: "d1", tipo_registro: "ADMISION", ciclo: 2, estado: "PENDIENTE", fecha_creacion: "2026-12-01T13:00:00Z", creada_por: "Auxiliar", asignado_a: "Asesor", motivos: [{ id: "m1", nombre: "Ilegible" }], observacion: "Corregir únicamente HEV", documentos: [], eventos: [], soportes: ["LDP", "CRC"].map(tipo_soporte => ({ id: tipo_soporte, tipo_soporte, nombre_archivo: `${tipo_soporte}.pdf`, fecha_envio: null, usuario_envia: "Asesor", estado: "ENVIADO" })) } as unknown as Awaited<ReturnType<typeof returnsApi.getReturn>>);
  mount("/facturacion/envio-soportes?devolucion=d1");
  expect(await screen.findByText("Gestión de devolución")).toBeVisible();
  expect(returnsApi.getReturn).toHaveBeenCalledWith("d1", expect.any(AbortSignal));
  expect(screen.queryByRole("search")).not.toBeInTheDocument();
  expect(screen.getByText("Corregir únicamente HEV")).toBeVisible();
  expect(screen.getByText("Ilegible")).toHaveAttribute("data-slot", "badge");
  expect(screen.getByLabelText("Seleccionar PDF para OTROS")).toBeInTheDocument();
  expect(screen.queryByRole("table", { name: "Soportes actuales" })).not.toBeInTheDocument();
  const information = screen.getByLabelText("Información del registro");
  expect(information.querySelectorAll("dt")).toHaveLength(12);
  expect(screen.queryByText("LDP.pdf")).toBeNull();
  expect(screen.queryByText("Archivo recibido")).toBeNull();
  expect(screen.getByText(/Cargue nuevamente todos los soportes/)).toBeVisible();
  const user = userEvent.setup();
  await user.upload(screen.getByLabelText("Seleccionar PDF para HEV"), pdf());
  expect(screen.getByRole("button", { name: "Enviar nuevamente" })).toBeDisabled();
  await user.upload(screen.getByLabelText("Seleccionar PDF para LDP"), pdf("l", "ldp.pdf"));
  expect(screen.getByRole("button", { name: "Enviar nuevamente" })).toBeDisabled();
  await user.upload(screen.getByLabelText("Seleccionar PDF para CRC"), pdf("c", "crc.pdf"));
  expect(screen.getByRole("button", { name: "Enviar nuevamente" })).toBeEnabled();
  expect(api.searchSupportRecord).not.toHaveBeenCalled();
  expect(api.uploadSupport).not.toHaveBeenCalled();
  expect(api.deliverSupports).not.toHaveBeenCalled();
  expect(api.deleteSupport).not.toHaveBeenCalled();
});

it.each([
  [403, "No tiene permiso para gestionar esta devolución."],
  [404, "No se encontró la devolución."],
  [409, "Esta devolución ya no admite cambios."],
] as const)("shows the return error for HTTP %s without normal support controls", async (status, message) => {
  vi.mocked(returnsApi.getReturn).mockRejectedValue(new ApiError(status, "Error", null));
  mount("/facturacion/envio-soportes?devolucion=d1");
  expect(await screen.findByText(message)).toBeVisible();
  expect(screen.queryByRole("search")).toBeNull();
  expect(screen.queryByRole("button", {name:"Enviar nuevamente"})).toBeNull();
  expect(api.getSupportRecord).not.toHaveBeenCalled();
});

it("validates type and number before searching", async () => {
  const user = userEvent.setup();
  mount();
  await user.click(screen.getByRole("button", { name: "Consultar" }));
  expect(screen.getByText("Seleccione el tipo de registro.")).toBeVisible();
  expect(screen.getByText("Ingrese el número de admisión o transacción.")).toBeVisible();
  expect(api.searchSupportRecord).not.toHaveBeenCalled();
});

it("shows the record and the ten admission support cards in order", async () => {
  const user = userEvent.setup();
  mount();
  await search(user);
  expect(await screen.findByRole("heading", { name: "Información de la admisión" })).toBeVisible();
  expect(api.searchSupportRecord).toHaveBeenCalledWith("admision", "79307");
  for (const code of ["LDP", "CRC", "OPF", "HEV", "HUA", "HAM", "PDX", "TAP", "FAT", "OTROS"]) {
    expect(screen.getByRole("region", { name: new RegExp(`^${code} –`) })).toBeVisible();
  }
  expect(screen.getByText("Sin factura")).toBeVisible();
});

it("reports a missing record and backend errors", async () => {
  const user = userEvent.setup();
  vi.mocked(api.searchSupportRecord).mockRejectedValue(new ApiError(404, "No se encontró el registro indicado.", null));
  mount();
  await search(user);
  expect(await screen.findByText("No existe un registro que coincida con los datos ingresados.")).toBeVisible();
  expect(screen.queryByRole("heading", { name: /Información de la admisión/ })).not.toBeInTheDocument();
});

it("disables upload and explains why when the record is not eligible", async () => {
  const user = userEvent.setup();
  vi.mocked(api.searchSupportRecord).mockResolvedValue({ ...record, elegible: false, motivo_no_elegible: "El registro está anulado." });
  mount();
  await search(user);
  expect(await screen.findByText(/El registro está anulado\./)).toBeVisible();
  expect(screen.getByRole("button", { name: "Enviar soportes" })).toBeDisabled();
  expect(screen.getByLabelText("Seleccionar PDF para HEV")).toBeDisabled();
});

it("rejects a fake PDF per file and blocks sending", async () => {
  const user = userEvent.setup({ applyAccept: false });
  mount();
  await search(user);
  await screen.findByRole("heading", { name: "Información de la admisión" });
  await user.upload(screen.getByLabelText("Seleccionar PDF para HEV"), new File(["PK zip"], "fake.pdf", { type: "application/pdf" }));
  expect(await screen.findByText("Solo se permiten archivos PDF.")).toBeVisible();
  expect(screen.getByRole("button", { name: "Enviar soportes" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Quitar fake.pdf" }));
  expect(screen.queryByText("fake.pdf")).not.toBeInTheDocument();
});

it("confirms, sends once, refreshes the record and reports success", async () => {
  const user = userEvent.setup();
  vi.mocked(api.uploadSupport).mockImplementation(async (_kind, _id, type) => ({ id: `s-${type}`, nombre_archivo: `${type}_79307.pdf` }));
  const sent = { ...record, estado_gestion: "Entregado", elegible: false, usuario_envia: "Ana Perez",
    soportes: [{ id: "s-HEV", tipo_soporte: "HEV", consecutivo: 1, nombre_archivo: "HEV_79307.pdf", tamano_bytes: 30, fecha_envio: "2026-12-02T10:00:00Z", usuario_envia: "Ana Perez" }] } as SupportRecord;
  mount();
  await search(user);
  await screen.findByRole("heading", { name: "Información de la admisión" });
  vi.mocked(api.getSupportRecord).mockResolvedValueOnce(record).mockResolvedValue({ ...sent, soportes: ["HEV", "LDP", "CRC"].map(tipo_soporte => ({ ...sent.soportes[0], id: `s-${tipo_soporte}`, tipo_soporte })) } as SupportRecord);
  await user.upload(screen.getByLabelText("Seleccionar PDF para HEV"), pdf());
  await attachMandatory(user);
  await user.click(screen.getByRole("button", { name: "Enviar soportes" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText("hev.pdf")).toBeVisible();
  await user.click(within(dialog).getByRole("button", { name: "Enviar soportes" }));
  await waitFor(() => expect(api.uploadSupport).toHaveBeenCalledTimes(3));
  expect(api.uploadSupport).toHaveBeenCalledWith("admision", "r1", "HEV", expect.any(File));
  expect(await screen.findByText("Los soportes fueron enviados y almacenados correctamente.")).toBeVisible();
  expect(await screen.findAllByText(/Ana Perez/)).toHaveLength(3);
  expect(api.deliverSupports).toHaveBeenCalledTimes(1);
  expect(api.getSupportRecord).toHaveBeenCalledWith("admision", "r1");
});

it("never reports success when the backend rejects the upload", async () => {
  const user = userEvent.setup();
  vi.mocked(api.uploadSupport).mockRejectedValue(new ApiError(503, "El almacenamiento de soportes no está disponible.", null));
  mount();
  await search(user);
  await screen.findByRole("heading", { name: "Información de la admisión" });
  await user.upload(screen.getByLabelText("Seleccionar PDF para HEV"), pdf());
  await attachMandatory(user);
  await user.click(screen.getByRole("button", { name: "Enviar soportes" }));
  await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Enviar soportes" }));
  expect(await screen.findAllByText("No se pudo cargar HEV. Vuelve a adjuntarlo.")).not.toHaveLength(0);
  expect(screen.queryByText("Los soportes fueron enviados y almacenados correctamente.")).not.toBeInTheDocument();
});

it("keeps every control in place while validation indicators appear and disappear", async () => {
  const user = userEvent.setup();
  mount();
  const form = screen.getByRole("search", { name: "Consultar registro" });
  const layout = () => Array.from(form.querySelectorAll("input, [role=combobox], [id$='-error']"), (node) => `${node.tagName}:${node.parentElement?.className}`);
  const before = layout();
  await user.click(within(form).getByRole("button", { name: "Consultar" }));
  expect(screen.getAllByRole("alert").map((node) => node.textContent)).toEqual(["Seleccione el tipo de registro.", "Ingrese el número de admisión o transacción."]);
  expect(layout()).toEqual(before);
  expect(form.querySelectorAll("p")).toHaveLength(0);
  expect(form.innerHTML).not.toContain("absolute");
  await user.type(screen.getByLabelText("Número de admisión o transacción"), "1");
  expect(screen.queryByText("Ingrese el número de admisión o transacción.")).not.toBeInTheDocument();
  expect(layout()).toEqual(before);
});

it("uses the requested widths, labels, placeholders and no icons in the buttons or fields", async () => {
  const user = userEvent.setup();
  mount();
  const form = screen.getByRole("search", { name: "Consultar registro" });
  for (const width of ["md:w-[260px]", "md:w-[170px]", "md:w-[165px]"]) expect(form.innerHTML).toContain(width);
  expect(form.innerHTML).toContain("md:flex-1"); // the number field takes all remaining width
  expect(within(form).getByText("Tipo de registro", { selector: "label" })).toBeVisible();
  expect(within(form).getByText("Número de admisión o transacción", { selector: "label" })).toBeVisible();
  expect(within(form).getByText("Seleccione...")).toBeVisible();
  expect(within(form).getByPlaceholderText("Ej: 79964")).toBeVisible();
  for (const name of ["Consultar", "Limpiar"]) expect(within(form).getByRole("button", { name }).querySelector("svg")).toBeNull();
  expect(form.querySelector("#support-number")?.parentElement?.querySelector("svg")).toBeNull();
  await user.hover(within(form).getByRole("button", { name: "Limpiar" }));
  expect(await screen.findByRole("tooltip")).toHaveTextContent("Limpiar consulta");
});

it("accepts only digits in the number field and keeps the value", async () => {
  const user = userEvent.setup();
  mount();
  const input = screen.getByLabelText("Número de admisión o transacción");
  await user.type(input, "79a9-64x");
  expect(input).toHaveValue("79964");
});

it("clears type, number, validation and results", async () => {
  const user = userEvent.setup();
  mount();
  await search(user);
  await screen.findByRole("heading", { name: "Información de la admisión" });
  await user.click(screen.getByRole("button", { name: "Limpiar" }));
  expect(screen.queryByRole("heading", { name: "Información de la admisión" })).not.toBeInTheDocument();
  expect(screen.getByLabelText("Número de admisión o transacción")).toHaveValue("");
});

it("keeps sending after a failure, never delivers a partial batch and retries only the failed file", async () => {
  const user = userEvent.setup();
  vi.mocked(api.uploadSupport).mockImplementation(async (_kind, _id, type) => {
    if (type === "CRC") throw new ApiError(422, "El PDF está incompleto o dañado.", null);
    return { id: type, nombre_archivo: `${type}.pdf` };
  });
  vi.mocked(api.deliverSupports).mockResolvedValue(undefined as never);
  mount();
  await search(user);
  await screen.findByRole("heading", { name: "Información de la admisión" });
  await user.upload(screen.getByLabelText("Seleccionar PDF para CRC"), pdf("c", "crc.pdf"));
  await user.upload(screen.getByLabelText("Seleccionar PDF para LDP"), pdf("l", "ldp.pdf"));
  await user.upload(screen.getByLabelText("Seleccionar PDF para HAM"), pdf("h", "ham.pdf"));
  await user.click(screen.getByRole("button", { name: "Enviar soportes" }));
  await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Enviar soportes" }));
  expect(await screen.findAllByText("No se pudo cargar CRC. Vuelve a adjuntarlo.")).not.toHaveLength(0);
  expect(api.uploadSupport).toHaveBeenCalledTimes(3);
  expect(api.deliverSupports).not.toHaveBeenCalled();
  // Retry: only the failed CRC goes again; then the batch is closed once.

  vi.mocked(api.uploadSupport).mockResolvedValue({ id: "CRC", nombre_archivo: "CRC.pdf" });
  await user.click(screen.getByRole("button", { name: "Reintentar crc.pdf" }));
  await waitFor(() => expect(api.deliverSupports).toHaveBeenCalledTimes(1));
  expect(api.uploadSupport).toHaveBeenCalledTimes(4);
  expect(api.uploadSupport).toHaveBeenCalledWith("admision", "r1", "CRC", expect.any(File));
});

it("binds files to the selected record without repeating admission and patient in the upload", async () => {
  const user = userEvent.setup();
  vi.mocked(api.uploadSupport).mockResolvedValue({ id: "s1", nombre_archivo: "HEV_79307.pdf" });
  vi.mocked(api.deliverSupports).mockResolvedValue(undefined as never);
  mount();
  await search(user);
  await screen.findByRole("heading", { name: "Información de la admisión" });
  expect(screen.queryByLabelText("Contexto de la carga")).not.toBeInTheDocument();
  await user.upload(screen.getByLabelText("Seleccionar PDF para HEV"), pdf());
  await attachMandatory(user);
  await user.click(screen.getByRole("button", { name: "Enviar soportes" }));
  await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Enviar soportes" }));
  await waitFor(() => expect(api.uploadSupport).toHaveBeenCalledWith("admision", "r1", "HEV", expect.any(File)));
  const card = screen.getByRole("region", { name: /^HEV –/ });
  expect(await within(card).findByText("Documento almacenado correctamente")).toBeVisible();
  expect(within(card).getByText("Enviado", { selector: "[data-slot=badge]" })).toBeVisible();
  expect(within(card).queryByText("Cargado correctamente")).not.toBeInTheDocument();
});

it("retries one failed file from its card without resending stored files, delivering only when none is left", async () => {
  const user = userEvent.setup();
  vi.mocked(api.uploadSupport).mockImplementation(async (_kind, _id, type) => {
    if (type === "CRC" || type === "TAP") throw new ApiError(422, `Rechazado ${type}`, null);
    return { id: type, nombre_archivo: `${type}.pdf` };
  });
  vi.mocked(api.deliverSupports).mockResolvedValue(undefined as never);
  mount();
  await search(user);
  await screen.findByRole("heading", { name: "Información de la admisión" });
  for (const [type, name] of [["CRC", "crc.pdf"], ["TAP", "tap.pdf"], ["LDP", "ldp.pdf"]]) await user.upload(screen.getByLabelText(`Seleccionar PDF para ${type}`), pdf(type, name));
  await user.click(screen.getByRole("button", { name: "Enviar soportes" }));
  await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Enviar soportes" }));
  expect(await screen.findByRole("button", { name: "Reintentar crc.pdf" })).toBeEnabled();
  expect(api.uploadSupport).toHaveBeenCalledTimes(3);
  expect(api.deliverSupports).not.toHaveBeenCalled();
  // Retry CRC only: it now succeeds, but TAP is still failed, so the record is not delivered yet.
  vi.mocked(api.uploadSupport).mockImplementation(async (_kind, _id, type) => ({ id: type, nombre_archivo: `${type}.pdf` }));
  await user.click(screen.getByRole("button", { name: "Reintentar crc.pdf" }));
  await waitFor(() => expect(api.uploadSupport).toHaveBeenCalledTimes(4));
  expect(api.uploadSupport).toHaveBeenCalledWith("admision", "r1", "CRC", expect.any(File));
  expect(api.deliverSupports).not.toHaveBeenCalled();
  // Retry the last failed file: the batch is complete and the record is delivered once.
  await user.click(await screen.findByRole("button", { name: "Reintentar tap.pdf" }));
  await waitFor(() => expect(api.deliverSupports).toHaveBeenCalledTimes(1));
  expect(api.uploadSupport).toHaveBeenCalledTimes(5);
  expect(api.uploadSupport).toHaveBeenLastCalledWith("admision", "r1", "TAP", expect.any(File));

  expect(vi.mocked(api.uploadSupport).mock.calls.map(call => call[2])).toEqual(["CRC", "TAP", "LDP", "CRC", "TAP"]);
  expect(vi.mocked(api.getSupportRecord).mock.invocationCallOrder.at(-2)).toBeLessThan(vi.mocked(api.deliverSupports).mock.invocationCallOrder[0]);
});

it("shows the initial empty state until a record is found, then hides it", async () => {
  const user = userEvent.setup();
  mount();
  expect(screen.getByText("Busque un registro para cargar soportes")).toBeVisible();
  expect(screen.getByText(/Seleccione el tipo de registro e ingrese el número de admisión o transacción para consultar la información y cargar los soportes/)).toBeVisible();
  await search(user);
  await screen.findByRole("heading", { name: "Información de la admisión" });
  expect(screen.queryByText("Busque un registro para cargar soportes")).not.toBeInTheDocument();
});

it("queries with Enter when the required fields are complete", async () => {
  const user = userEvent.setup();
  mount();
  await user.click(screen.getByRole("combobox", { name: "Tipo de registro" }));
  await user.click(await screen.findByRole("option", { name: "Admisión" }));
  await user.type(screen.getByLabelText("Número de admisión o transacción"), "79307{Enter}");
  expect(api.searchSupportRecord).toHaveBeenCalledWith("admision", "79307");
});

it("informs when no record matches and restores the initial state on clear", async () => {
  const user = userEvent.setup();
  vi.mocked(api.searchSupportRecord).mockRejectedValue(new ApiError(404, "No se encontró el registro indicado.", null));
  mount();
  await search(user);
  expect(await screen.findByText("No existe un registro que coincida con los datos ingresados.")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Limpiar" }));
  expect(screen.queryByText("No existe un registro que coincida con los datos ingresados.")).not.toBeInTheDocument();
  expect(screen.getByText("Busque un registro para cargar soportes")).toBeVisible();
});

it("reports a query error and allows consulting again", async () => {
  const user = userEvent.setup();
  vi.mocked(api.searchSupportRecord).mockRejectedValueOnce(new ApiError(500, "boom", null));
  mount();
  await search(user);
  expect(await screen.findByText(/Ocurrió un problema al consultar el registro/)).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Volver a consultar" }));
  expect(await screen.findByRole("heading", { name: "Información de la admisión" })).toBeVisible();
  expect(api.searchSupportRecord).toHaveBeenCalledTimes(2);
});

it("shows only LDP, OPF, HEV and PDX for a transaction", async () => {
  const user = userEvent.setup();
  vi.mocked(api.searchSupportRecord).mockResolvedValue({ ...record, tipo: "transaccion", numero: "277923" });
  mount();
  await user.click(screen.getByRole("combobox", { name: "Tipo de registro" }));
  await user.click(await screen.findByRole("option", { name: "Transacción" }));
  await user.type(screen.getByLabelText("Número de admisión o transacción"), "277923");
  await user.click(screen.getByRole("button", { name: "Consultar" }));
  await screen.findByRole("heading", { name: "Información de la transacción" });
  const titles = screen.getAllByRole("region", { name: / – / }).map((node) => node.getAttribute("aria-label")?.split(" – ")[0]);
  expect(titles).toEqual(["LDP", "OPF", "HEV", "PDX"]);
  expect(within(screen.getByRole("region", { name: /^HEV –/ })).getByText("(Opcional)")).toBeVisible();
  expect(screen.queryByLabelText("Seleccionar PDF para CRC")).not.toBeInTheDocument();
});

it.each([true, false])("sends a transaction with HEV attached=%s, keeping HEV optional", async withHev => {
  const user = userEvent.setup();
  const transaction: SupportRecord = { ...record, tipo: "transaccion" };
  vi.mocked(api.searchSupportRecord).mockResolvedValue(transaction);
  vi.mocked(api.getSupportRecord).mockImplementation(async () => ({ ...transaction, soportes: ["LDP", ...(withHev ? ["HEV"] : [])].map(type => ({ id: "s1", tipo_soporte: type, consecutivo: 1, nombre_archivo: "file.pdf", tamano_bytes: 30, fecha_envio: null, usuario_envia: null })) } as SupportRecord));
  vi.mocked(api.uploadSupport).mockResolvedValue({ id: "s1", nombre_archivo: "file.pdf" });
  vi.mocked(api.deliverSupports).mockResolvedValue(undefined as never);
  mount();
  await user.click(screen.getByRole("combobox", { name: "Tipo de registro" }));
  await user.click(await screen.findByRole("option", { name: "Transacción" }));
  await user.type(screen.getByLabelText("Número de admisión o transacción"), "79307");
  await user.click(screen.getByRole("button", { name: "Consultar" }));
  await screen.findByRole("heading", { name: "Información de la transacción" });
  for (const code of ["CRC", "HUA", "HAM", "TAP", "FAT", "OTROS"]) expect(screen.queryByLabelText(`Seleccionar PDF para ${code}`)).toBeNull();
  await user.upload(screen.getByLabelText("Seleccionar PDF para LDP"), pdf("l", "ldp.pdf"));
  if (withHev) await user.upload(screen.getByLabelText("Seleccionar PDF para HEV"), pdf());
  await user.click(screen.getByRole("button", { name: "Enviar soportes" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getAllByRole("listitem")).toHaveLength(withHev ? 2 : 1);
  if (withHev) expect(within(dialog).getByText("hev.pdf")).toBeVisible();
  await user.click(within(dialog).getByRole("button", { name: "Enviar soportes" }));
  await waitFor(() => expect(api.deliverSupports).toHaveBeenCalledWith("transaccion", "r1"));
  expect(api.uploadSupport).toHaveBeenCalledTimes(withHev ? 2 : 1);
  expect(api.uploadSupport).toHaveBeenCalledWith("transaccion", "r1", "LDP", expect.any(File));
  if (withHev) expect(api.uploadSupport).toHaveBeenCalledWith("transaccion", "r1", "HEV", expect.any(File));
});

it("does not allow sending until every mandatory support is attached", async () => {
  const user = userEvent.setup();
  mount();
  await search(user);
  await screen.findByRole("heading", { name: "Información de la admisión" });
  await user.upload(screen.getByLabelText("Seleccionar PDF para LDP"), pdf("l", "ldp.pdf"));
  expect(screen.getByRole("button", { name: "Enviar soportes" })).toBeDisabled();
  expect(screen.queryByText(/Falta adjuntar/)).not.toBeInTheDocument();
  await user.upload(screen.getByLabelText("Seleccionar PDF para CRC"), pdf("c", "crc.pdf"));
  expect(screen.getByRole("button", { name: "Enviar soportes" })).toBeEnabled();
});

it("adds up to two independent OTROS cards, all titled OTROS, and sends each file as OTROS", async () => {
  const user = userEvent.setup();
  vi.mocked(api.uploadSupport).mockResolvedValue({ id: "s", nombre_archivo: "x.pdf" });
  vi.mocked(api.deliverSupports).mockResolvedValue(undefined as never);
  mount();
  await search(user);
  await screen.findByRole("heading", { name: "Información de la admisión" });
  expect(screen.getAllByRole("region", { name: /^OTROS –/ })).toHaveLength(1);
  await user.click(screen.getByRole("button", { name: "Agregar otro documento" }));
  await user.click(screen.getByRole("button", { name: "Agregar otro documento" }));
  expect(screen.getAllByRole("region", { name: /^OTROS –/ })).toHaveLength(3);
  expect(screen.queryByRole("button", { name: "Agregar otro documento" })).not.toBeInTheDocument();
  expect(screen.queryByText(/OTRO \d/)).not.toBeInTheDocument();
  const inputs = screen.getAllByLabelText("Seleccionar PDF para OTROS");
  await user.upload(inputs[0], pdf("1", "a.pdf"));
  await user.upload(inputs[1], pdf("2", "b.pdf"));
  await user.upload(inputs[2], pdf("3", "c.pdf"));
  await attachMandatory(user);
  await user.click(screen.getByRole("button", { name: "Enviar soportes" }));
  await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Enviar soportes" }));
  await waitFor(() => expect(vi.mocked(api.uploadSupport).mock.calls.filter((call) => call[2] === "OTROS")).toHaveLength(3));
});

it("states format and size once and cancels extra OTROS cards (empty at once, with a file after confirming)", async () => {
  const user = userEvent.setup();
  mount();
  await search(user);
  await screen.findByRole("heading", { name: "Información de la admisión" });
  expect(screen.getByText(/^Formato aceptado: PDF, máximo .* por archivo\.$/)).toBeVisible();
  expect(screen.queryByText(/·\s*Máximo/)).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Eliminar categoría/ })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Agregar otro documento" }));
  await user.click(screen.getByRole("button", { name: "Agregar otro documento" }));
  expect(screen.queryByRole("button", { name: "Agregar otro documento" })).not.toBeInTheDocument();
  const inputs = screen.getAllByLabelText("Seleccionar PDF para OTROS");
  await user.upload(inputs[1], pdf("1", "a.pdf"));
  await user.click(screen.getAllByRole("button", { name: "Eliminar categoría OTROS" })[0]);
  expect(screen.getByRole("alertdialog")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Eliminar categoría" }));
  expect(screen.getAllByRole("region", { name: /^OTROS –/ })).toHaveLength(2);
  await user.click(screen.getByRole("button", { name: "Agregar otro documento" }));
  expect(screen.getAllByRole("region", { name: /^OTROS –/ })).toHaveLength(3);
  await user.click(screen.getAllByRole("button", { name: "Eliminar categoría OTROS" })[0]);
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  expect(screen.getAllByRole("region", { name: /^OTROS –/ })).toHaveLength(2);
});

it("keeps default search actions enabled and validates only on submit", async () => {
  const user = userEvent.setup();
  const onSearch = vi.fn();
  const onClear = vi.fn();
  render(<SupportSearchCard searching={false} onSearch={onSearch} onClear={onClear} />);
  expect(screen.getByRole("button", { name: "Consultar" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Limpiar" })).toBeEnabled();
  await user.click(screen.getByRole("button", { name: "Consultar" }));
  expect(screen.getByRole("button", { name: "Seleccione el tipo de registro." })).toBeVisible();
  expect(screen.getByRole("button", { name: "Ingrese el número de admisión o transacción." })).toBeVisible();
  expect(onSearch).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Limpiar" }));
  expect(onClear).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("the record number is a plain identifier field that Chrome cannot treat as a payment field", () => {
  render(<SupportSearchCard searching={false} onSearch={() => undefined} onClear={() => undefined} />);
  const field = screen.getByLabelText("Número de admisión o transacción");
  expect(field).toHaveAttribute("type", "text");
  expect(field).toHaveAttribute("name", "numero_registro");
  expect(field).toHaveAttribute("autocomplete", "off");
  expect(field).not.toHaveAttribute("pattern");
});

function returnDetail(overrides: Partial<ReturnDetail> = {}): ReturnDetail {
  return { id: "d1", id_registro: "r1", numero: "79307", tipo_registro: "ADMISION", ciclo: 2, estado: "PENDIENTE", es_propia: false,
    fecha_creacion: "2026-12-01T13:00:00Z", fecha_reenvio: null, creada_por: "Auxiliar", asignado_a: "Asesor",
    paciente: record.paciente, numero_documento: record.numero_documento, empresa: record.empresa, numero_factura: null,
    motivo_general: "", motivo: null, id_anterior: null, resultado_revision: null, documentos: [], eventos: [],
    motivos: [{ id: "m", nombre: "Ilegible" }], observacion: "Corrija los documentos\nSin omitir páginas",
    soportes_a_cargar: [{ tipo_soporte: "LDP", consecutivo: 1 }, { tipo_soporte: "CRC", consecutivo: 1 }],
    soportes: ["LDP", "CRC"].map(type => ({ id: type, tipo_soporte: type as "LDP" | "CRC", consecutivo: 1,
      nombre_archivo: type + ".pdf", fecha_envio: null, usuario_envia: "Ana", estado: "ENVIADO" })), ...overrides };
}

it("keeps normal record rendering identical when return context is omitted", () => {
  const view = render(<SupportRecordCard record={record} />);
  const before = view.container.innerHTML;
  expect(Array.from(view.container.querySelectorAll("dt"), node => node.textContent)).toEqual([
    "Número de admisión:", "Paciente:", "Documento:", "Empresa / EPS:", "Fecha de admisión:", "Estado de origen:", "Estado de gestión:", "Número de factura:",
  ]);
  view.rerender(<SupportRecordCard record={record} returnContext={undefined} />);
  expect(view.container.innerHTML).toBe(before);
});

it("uploads the complete set, keeps confirmed files on failure, and retries individually before resending", async () => {
  const user = userEvent.setup();
  vi.mocked(returnsApi.getReturn).mockResolvedValue(returnDetail());
  vi.mocked(returnsApi.uploadReturnCorrection).mockImplementation(async (_id, type) => {
    if (type === "CRC") throw new Error("Almacenamiento no disponible");
    return { id: type, version: 1 };
  });
  vi.mocked(returnsApi.resendReturn).mockResolvedValue({ id: "d1", estado: "REENVIADA" });
  mount("/facturacion/envio-soportes?devolucion=d1");
  await screen.findByText("Gestión de devolución");
  expect(screen.getByRole("button", { name: "Enviar nuevamente" })).toBeDisabled();
  await user.upload(screen.getByLabelText("Seleccionar PDF para LDP"), pdf("l", "new-ldp.pdf"));
  await user.upload(screen.getByLabelText("Seleccionar PDF para HEV"), pdf("h", "new-hev.pdf"));
  await user.upload(screen.getByLabelText("Seleccionar PDF para CRC"), pdf("c", "new-crc.pdf"));
  expect(screen.getAllByText("Listo para enviar")).toHaveLength(3);
  expect(screen.queryByText("Reemplazado")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Enviar nuevamente" }));
  await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Enviar nuevamente" }));
  expect(await screen.findByText("Error de carga")).toBeVisible();
  expect(screen.getAllByText("Reemplazado")).toHaveLength(2);
  expect(returnsApi.uploadReturnCorrection).toHaveBeenCalledTimes(3);
  expect(returnsApi.resendReturn).not.toHaveBeenCalled();
  vi.mocked(returnsApi.uploadReturnCorrection).mockResolvedValue({ id: "CRC", version: 1 });
  await user.click(screen.getByRole("button", { name: "Reintentar new-crc.pdf" }));
  await waitFor(() => expect(returnsApi.resendReturn).toHaveBeenCalledTimes(1));
  expect(returnsApi.uploadReturnCorrection).toHaveBeenCalledTimes(4);
  expect(returnsApi.uploadReturnCorrection).toHaveBeenLastCalledWith("d1", "CRC", expect.any(File), undefined);
  expect(api.uploadSupport).not.toHaveBeenCalled();
  expect(api.deleteSupport).not.toHaveBeenCalled();
  expect(api.deliverSupports).not.toHaveBeenCalled();
  expect(screen.getByRole("link", { name: "Volver a Mis devoluciones" })).toBeVisible();
});

it("keeps the original OTROS ordinal as a required slot and assigns the next free ordinal up to three", async () => {
  const user = userEvent.setup();
  const detail = returnDetail();
  detail.soportes_a_cargar!.push({ tipo_soporte: "OTROS", consecutivo: 2 });
  vi.mocked(returnsApi.getReturn).mockResolvedValue(detail);
  vi.mocked(returnsApi.uploadReturnCorrection).mockResolvedValue({ id: "o", version: 2 });
  mount("/facturacion/envio-soportes?devolucion=d1");
  await screen.findByText("Gestión de devolución");
  expect(screen.queryByText("old-other.pdf")).toBeNull();
  await user.upload(screen.getByLabelText("Seleccionar PDF para LDP"), pdf("l", "ldp.pdf"));
  await user.upload(screen.getByLabelText("Seleccionar PDF para CRC"), pdf("c", "crc.pdf"));
  expect(screen.getByRole("button", { name: "Enviar nuevamente" })).toBeDisabled();
  await user.upload(screen.getByLabelText("Seleccionar PDF para OTROS"), pdf("2", "replace-other.pdf"));
  await user.click(screen.getByRole("button", { name: "Agregar otro documento" }));
  await user.upload(screen.getAllByLabelText("Seleccionar PDF para OTROS")[1], pdf("1", "new-other.pdf"));
  await user.click(screen.getByRole("button", { name: "Agregar otro documento" }));
  expect(screen.getAllByRole("region", { name: /^OTROS –/ })).toHaveLength(3);
  expect(screen.queryByRole("button", { name: "Agregar otro documento" })).toBeNull();
  await user.click(screen.getByRole("button", { name: "Enviar nuevamente" }));
  await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Enviar nuevamente" }));
  await waitFor(() => expect(returnsApi.uploadReturnCorrection).toHaveBeenCalledTimes(4));
  expect(returnsApi.uploadReturnCorrection).toHaveBeenCalledWith("d1", "OTROS", expect.objectContaining({ name: "replace-other.pdf" }), 2);
  expect(returnsApi.uploadReturnCorrection).toHaveBeenCalledWith("d1", "OTROS", expect.objectContaining({ name: "new-other.pdf" }), 1);
});

it.each(["REENVIADA", "ACEPTADA", "REEMPLAZADA", "CANCELADA"] as const)("shows read-only record and reasons for %s", async estado => {
  vi.mocked(returnsApi.getReturn).mockResolvedValue(returnDetail({ estado, estado_origen: null }));
  mount("/facturacion/envio-soportes?devolucion=d1");
  expect(await screen.findByText(/Esta devolución ya no admite cambios/)).toBeVisible();
  expect(screen.getByLabelText("Información del registro").querySelectorAll("dt")).toHaveLength(12);
  expect(screen.getByText("Ilegible")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Enviar nuevamente" })).toBeNull();
  expect(screen.queryByRole("table", { name: "Soportes actuales" })).toBeNull();
});

 it("cancels confirmation without losing the selected files or uploading", async () => {
  const user = userEvent.setup();
  mount();
  await search(user);
  await screen.findByRole("heading", { name: "Información de la admisión" });
  await attachMandatory(user);
  await user.click(screen.getByRole("button", { name: "Enviar soportes" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText("Documentos a enviar (2)")).toBeVisible();
  await user.click(within(dialog).getByRole("button", { name: "Cancelar" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(api.uploadSupport).not.toHaveBeenCalled();
  expect(api.deliverSupports).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Enviar soportes" })).toBeEnabled();
  await user.click(screen.getByRole("button", { name: "Enviar soportes" }));
  expect(within(await screen.findByRole("dialog")).getAllByRole("listitem")).toHaveLength(2);
});

it("keeps uploading LDP attached while CRC waits and blocks duplicate confirmation", async () => {
  const user = userEvent.setup();
  vi.mocked(api.uploadSupport).mockImplementation(() => new Promise(() => {}));
  mount(); await search(user); await attachMandatory(user);
  await user.click(screen.getByRole("button", { name: "Enviar soportes" }));
  const dialog = await screen.findByRole("dialog");
  await user.dblClick(within(dialog).getByRole("button", { name: "Enviar soportes" }));
  expect(await within(dialog).findByText("LDP se está cargando. Espera a que finalice.")).toBeVisible();
  expect(within(dialog).queryByText(/Falta adjuntar/)).toBeNull();
  expect(within(dialog).getByText("Listo para enviar")).toBeVisible();
  expect(within(dialog).getByRole("button", { name: "Enviando…" })).toBeDisabled();
  expect(api.uploadSupport).toHaveBeenCalledTimes(1);
  expect(api.deliverSupports).not.toHaveBeenCalled();
});

it.each(["id mismatch", "other record", "refetch failure", "missing type"] as const)("blocks unconfirmed persistence (%s) and retries idempotently", async scenario => {
  const user = userEvent.setup();
  const stored: SupportRecord = { ...record, soportes: (["LDP", "CRC"] as const).map(type => ({
    id: type, tipo_soporte: type, consecutivo: 1, nombre_archivo: type + ".pdf", tamano_bytes: 30, fecha_envio: null, usuario_envia: null,
  })) };
  vi.mocked(api.uploadSupport).mockImplementation(async (_kind, _id, type) => ({ id: type, nombre_archivo: type + ".pdf" }));
  const bad = scenario === "other record" ? { ...stored, id: "another" }
    : scenario === "missing type" ? { ...stored, soportes: stored.soportes.slice(1) }
    : { ...stored, soportes: stored.soportes.map(s => s.tipo_soporte === "LDP" ? { ...s, id: "wrong" } : s) };
  vi.mocked(api.getSupportRecord).mockResolvedValue(stored).mockResolvedValueOnce(record);
  if (scenario === "refetch failure") vi.mocked(api.getSupportRecord).mockRejectedValueOnce(new Error("Refresh unavailable"));
  else vi.mocked(api.getSupportRecord).mockResolvedValueOnce(bad);
  mount(); await search(user); await attachMandatory(user);
  await user.click(screen.getByRole("button", { name: "Enviar soportes" }));
  await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Enviar soportes" }));
  expect(await screen.findByText("No se pudo cargar LDP. Vuelve a adjuntarlo.")).toBeVisible();
  expect(api.deliverSupports).not.toHaveBeenCalled();
  expect(api.uploadSupport).toHaveBeenCalledTimes(2);
  expect(api.deleteSupport).not.toHaveBeenCalled();
  expect(screen.queryByText(/Falta adjuntar/)).toBeNull();
  const bothAffected = scenario === "other record" || scenario === "refetch failure";
  if (bothAffected) {
    expect(screen.getByText("No se pudo cargar CRC. Vuelve a adjuntarlo.")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Reintentar crc.pdf" }));
    await waitFor(() => expect(api.uploadSupport).toHaveBeenCalledTimes(3));
    expect(api.deliverSupports).not.toHaveBeenCalled();
  }
  await user.click(screen.getByRole("button", { name: "Reintentar ldp.pdf" }));
  await waitFor(() => expect(api.deliverSupports).toHaveBeenCalledTimes(1));
  expect(vi.mocked(api.uploadSupport).mock.calls.map(call => call[2])).toEqual(bothAffected ? ["LDP", "CRC", "CRC", "LDP"] : ["LDP", "CRC", "LDP"]);
  expect(api.uploadSupport).toHaveBeenLastCalledWith("admision", "r1", "LDP", expect.objectContaining({ name: "ldp.pdf" }));
  expect(vi.mocked(api.getSupportRecord).mock.invocationCallOrder.at(-2)).toBeLessThan(vi.mocked(api.deliverSupports).mock.invocationCallOrder[0]);
  expect(api.deleteSupport).not.toHaveBeenCalled();
});

it.each([
 { estado: "PENDIENTE", id_asignado: "assignee", allowed: true, fails: false },
 { estado: "PENDIENTE", id_asignado: "assignee", allowed: true, fails: true },
 { estado: "PENDIENTE", id_asignado: "assignee", allowed: false, fails: false, readOnly: true },
 { estado: "EN_GESTION", id_asignado: "assignee", allowed: false, fails: false },
 { estado: "PENDIENTE", id_asignado: "someone-else", allowed: false, fails: false },
])("starts management only for a pending assignee and silently tolerates failure: %j", async ({estado, id_asignado, allowed, fails, readOnly}) => {
 hasPermission.mockImplementation(p => p === (readOnly ? "facturacion.devoluciones.gestionar" : "facturacion.devoluciones.corregir"));
 vi.mocked(returnsApi.getReturn).mockResolvedValue(returnDetail({estado: estado as ReturnDetail["estado"], id_asignado}));
 if (fails) vi.mocked(returnsApi.startReturnManagement).mockRejectedValue(new Error("Start unavailable"));
 else vi.mocked(returnsApi.startReturnManagement).mockResolvedValue({id:"d1",estado:"EN_GESTION"});
 mount("/facturacion/envio-soportes?devolucion=d1");
 expect(await screen.findByText("Gestión de devolución")).toBeVisible();
 await waitFor(() => expect(screen.getByLabelText("Seleccionar PDF para HEV")).toBeEnabled());
 expect(returnsApi.startReturnManagement).toHaveBeenCalledTimes(allowed ? 1 : 0);
 if (allowed) expect(returnsApi.startReturnManagement).toHaveBeenCalledWith("d1");
 expect(screen.queryByText("Start unavailable")).toBeNull();
 expect(returnsApi.resendReturn).not.toHaveBeenCalled();
});
