// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { SupportReturnMode } from "../../pages/support-return-context";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/shared/toast/toast-provider";
import * as api from "../../api/returns-api";
import type { ReturnDetail, ReturnLookup, ReturnPage, ReturnRow } from "../../return-types";
import { ReturnReasons, RecordInformation, ReturnSummary } from "./return-detail-body";
import { EventTimeline } from "./return-timeline";
import { formatDateTime } from "../../format-datetime";
import { ReturnsList } from "./returns-list";
import { AdvisorReturns } from "./advisor-returns";
import { AuxiliarReturns } from "./auxiliar-returns";
import { AuxiliarDetailDialog } from "./auxiliar-detail-dialog";
import { AuxiliarCreateDialog } from "./auxiliar-create-dialog";
import { ReturnHistoryDialog } from "./return-history-dialog";

vi.mock("../../api/returns-api");
let roles: string[] | undefined;
let denied: string[] = [];
vi.mock("@/features/auth/use-auth", () => ({useAuth: () => ({roles,user:{id:"advisor"},hasPermission:(code: string)=>!denied.includes(code)})}));

const row: ReturnRow = {
  es_propia: false,
  id: "d1", tipo_registro: "ADMISION", id_registro: "r1", ciclo: 1, estado: "REENVIADA", motivo_general: "Soportes ilegibles",
  fecha_creacion: "2026-12-01T13:00:00Z", fecha_reenvio: null, numero: "79308", numero_factura: null, empresa: "EPS Norte",
  paciente: "Sari Alegria", numero_documento: "1059984442", asignado_a: "Juan Perez", creada_por: "Ana Aux",
};
const page = (items: ReturnRow[]): ReturnPage => ({ items, total: items.length, limit: 10, offset: 0 });
const lookup: ReturnLookup = {
  id: "r1", tipo: "admision", numero: "79308", fecha: "2026-12-01T13:00:00Z", numero_factura: null, empresa: "EPS Norte", tipo_documento: "CC",
  numero_documento: "1059984442", paciente: "Sari Alegria", usuario_envia: "Juan Perez", fecha_entrega_soportes: "2026-12-02T13:00:00Z",
  soportes: ["HEV", "PDX", "CRC"].map((code, index) => ({ id: `s${index}`, tipo_soporte: code as "HEV", consecutivo: 1, nombre_archivo: `${code}_79308.pdf`, fecha_envio: "2026-12-02T13:00:00Z", usuario_envia: "Juan Perez", estado: "Enviado" })),
  tipos_faltantes: [], bloqueo: null,
};
const version = (id: string, n: number, origen: "ORIGINAL" | "CORRECCION") => ({ id, version: n, origen, nombre_archivo: `HEV_79308_v${n}.pdf`, tamano_bytes: 1200, fecha: "2026-12-02T13:00:00Z" });
const detail = (estado: ReturnDetail["estado"], docStatus: "PENDIENTE" | "CORREGIDO" = "PENDIENTE"): ReturnDetail => ({
  ...row, estado, motivos: [{id:"m1",nombre:"Documento ilegible"}], observacion: "Revisar soportes", soportes: lookup.soportes, tipos_faltantes: ["PDX"], motivo: null, id_anterior: null, resultado_revision: null, eventos: [{ id: "e1", accion: "CREADA", detalle: null, fecha: "2026-12-01T13:00:00Z", usuario: "Ana Aux" }],
  documentos: [
    { id: "x1", tipo_soporte: "HEV", faltante: false, motivo: "Ilegible", observacion: "HEV ilegible", estado: docStatus, versiones: [version("v1", 1, "ORIGINAL")] },
    { id: "x2", tipo_soporte: "CRC", faltante: false, motivo: null, observacion: "Falta firma", estado: docStatus, versiones: [version("v2", 1, "ORIGINAL")] },
  ],
});
const pdf = (tag: string, name: string) => new File([`%PDF-1.4 ${tag}\n%%EOF\n`], name, { type: "application/pdf" });

function mountAux() {
  return render(<MemoryRouter><ToastProvider><AuxiliarReturns openId={null} /></ToastProvider></MemoryRouter>);
}

beforeEach(() => {
  roles = undefined;
  sessionStorage.clear();
  vi.mocked(api.listReturns).mockResolvedValue(page([row]));
  vi.mocked(api.getReturn).mockResolvedValue(detail("REENVIADA"));
  vi.mocked(api.listReturnReasons).mockResolvedValue([{ id: "m1", nombre: "Documento ilegible" }, { id: "m2", nombre: "Falta firma" }] as never);
});
afterEach(() => { cleanup(); vi.resetAllMocks(); });

it.each(["advisor", "auxiliar"])("renders consultation and cycle history for %s", async role => {
  const user = userEvent.setup();
  const value = detail("REENVIADA");
  value.asignado_a = null;
  value.documentos[0].versiones.push(version("v3", 2, "CORRECCION"));
  value.eventos.unshift({ id: "e2", accion: "REENVIADA", detalle: "Envío real", fecha: "2026-12-03T13:00:00Z", usuario: "Juan Perez" });
  vi.mocked(api.downloadReturnFile).mockRejectedValue(new Error("Archivo no disponible"));
  vi.mocked(api.getReturn).mockResolvedValue(value);
  vi.mocked(api.getReturnHistory).mockResolvedValue([{ ...value, id: "d2", ciclo: 2, observacion: "Segunda revisión" }, value]);
  if (role === "advisor") render(<MemoryRouter><ToastProvider><AdvisorReturns openId="d1" /></ToastProvider></MemoryRouter>);
  else { mountAux(); await user.click((await screen.findAllByRole("button", { name: /Consultar detalle admisión 79308/ }))[0]); }
  const dialog = within(await screen.findByRole("dialog"));
  expect(dialog.getByRole("heading", { name: "Detalle de la devolución" })).toBeVisible();
  const content = screen.getByRole("dialog");
  expect(content).toHaveClass("w-[95vw]", "sm:max-w-[min(95vw,1440px)]", "h-auto", "max-h-[calc(100dvh-2rem)]", "overflow-y-auto");
  // Same section pattern as «Historial completo»: a panel with its own header for every block.
  for (const name of ["Información del creador", "Motivos de devolución", "Observaciones del registro", "Trazabilidad del proceso"]) {
    expect(dialog.getByRole("region", { name }).querySelector("h3")!.parentElement!.previousElementSibling!.querySelector("svg")).not.toBeNull();
  }
  expect(Array.from(dialog.getByRole("region", { name: "Información del creador" }).querySelectorAll("dt"), node => node.textContent)).toEqual(["Usuario que realizó la devolución:", "Fecha de creación:"]);
  expect(content.querySelector('[data-slot="dialog-header"] svg.lucide-file-text')).not.toBeNull();
  expect(Array.from(content.querySelectorAll("h3"), node => node.textContent)).toEqual(["Información del registro", "Información del creador", "Motivos de devolución", "Observaciones del registro", "Trazabilidad del proceso"]);
  const record = dialog.getByRole("region", { name: "Información del registro" });
  expectRecordPattern(record);
  expect(Array.from(record.querySelectorAll("dt"), node => node.textContent)).toEqual(["Tipo de registro:", "Número de admisión o transacción:", "Ciclo:", "Paciente:", "Documento de identificación:", "Empresa / EPS:", "Número de factura:", "Usuario que realizó la devolución:", "Asesor asignado:", "Fecha de devolución:", "Estado de devolución:"]);
  expect(dialog.getByRole("heading", { name: "Información del creador" }).closest("section")?.parentElement).toHaveClass("md:grid-cols-2");
  expect(dialog.getByText("Documento ilegible")).toHaveClass("bg-amber-50", "text-amber-700");
  expect(dialog.getByText("Sin factura")).toBeVisible();
  expect(dialog.getAllByText("Sin información").length).toBeGreaterThan(0);
  expect(dialog.getAllByText("Revisar soportes")).toHaveLength(1);
  expect(dialog.getByText("Documento ilegible")).toHaveAttribute("data-slot", "badge");
  expect(dialog.queryByRole("textbox")).toBeNull();
  expect(dialog.queryByText("Soportes actuales del registro")).toBeNull();
  expect(dialog.queryByRole("table", { name: "Soportes actuales" })).toBeNull();
  const events = dialog.getByRole("list", { name: "Trazabilidad del proceso" });
  const items = within(events).getAllByRole("listitem");
  expect(items).toHaveLength(2);
  expect(items[0]).toHaveClass("rounded-lg", "bg-gray-50", "text-sm", "dark:bg-white/5");
  expect(items[0].querySelector("svg.lucide-history")).not.toBeNull();
  expect(items[0]).toHaveTextContent("Devolución creada");
  expect(items[0]).toHaveTextContent("Pendiente");
  expect(items[1]).toHaveTextContent("Soportes reenviados");
  expect(items[1]).toHaveTextContent("Juan Perez");
  expect(items[1]).toHaveTextContent("Envío real");
  await user.click(dialog.getByRole("button", { name: "Historial completo" }));
  const history = within(await screen.findByRole("dialog", { name: "Historial completo" }));
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
  expect(screen.queryByRole("dialog", { name: "Detalle de la devolución" })).toBeNull();
  const tabs = history.getAllByRole("tab");
  expect(tabs.map(tab => tab.textContent)).toEqual(["Ciclo 1", "Ciclo 2"]);
  expect(tabs[0]).toHaveAttribute("aria-selected", "true");
  const historyDialog = screen.getByRole("dialog");
  expect(historyDialog).toHaveClass("w-[95vw]", "sm:max-w-[min(95vw,1440px)]", "h-auto", "max-h-[calc(100dvh-2rem)]", "overflow-y-auto");
  expect(historyDialog.querySelector('[data-slot="dialog-header"] svg.lucide-history')).not.toBeNull();
  for (const tab of tabs) {
    await user.click(tab);
    expect(tab).toHaveAttribute("aria-selected", "true");
    const panel = within(history.getByRole("tabpanel"));
    expect(panel.getAllByRole("heading", { level: 3 }).map(h => h.textContent)).toEqual(["Información del registro", "Información del creador", "Motivos de devolución", "Observaciones del registro", "Documentos corregidos / enviados en este ciclo", "Resultado del ciclo"]);
    expectRecordPattern(panel.getByRole("region", { name: "Información del registro" }));
    expect(panel.getByRole("region", { name: "Información del registro" }).querySelectorAll("dt")).toHaveLength(11);
    expect(panel.getByText("Estado final:")).toBeVisible();
    expect(panel.getByText("Resultado de revisión:")).toBeVisible();
    expect(panel.getByText("Documento ilegible")).toBeVisible();
  }
  expect(history.getByText("Segunda revisión")).toBeVisible();
  const footerButton = historyDialog.querySelector('[data-slot="dialog-footer"] button')!;
  expect(footerButton).toHaveClass("h-(--control-height)");
  expect(footerButton.querySelector("svg")).not.toBeNull();
  await user.click(history.getByRole("button", { name: "Volver al detalle" }));
  expect(await screen.findByRole("dialog", { name: "Detalle de la devolución" })).toBeVisible();
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
  expect(api.getReturnHistory).toHaveBeenCalledTimes(1);
});

function Location() { const location = useLocation(); return <output>{location.pathname}{location.search}</output>; }
it("shows advisor company fallback and ordered columns and navigates to support delivery", async () => {
  vi.mocked(api.listReturns).mockResolvedValue(page([{...row, empresa: ""}]));
  render(<MemoryRouter><ToastProvider><Location /><ReturnsList title="Mis devoluciones" view="mias" detailed={false} statuses={["PENDIENTE"]} actionLabel="Gestionar" onOpen={vi.fn()} /></ToastProvider></MemoryRouter>);
  expect(await screen.findByText("Sin empresa / EPS")).toBeVisible();
  expect(screen.getAllByRole("columnheader").map(node => node.textContent)).toEqual(["Acciones", "Estado de devolución", "Tipo de registro", "Número de admisión o transacción", "Paciente", "Empresa / EPS", "Motivo de devolución", "Fecha de devolución"]);
  await userEvent.setup().click(screen.getByRole("button", {name:"Gestionar admisión 79308"}));
  expect(screen.getByText("/facturacion/envio-soportes?devolucion=d1")).toBeVisible();
});

it("restores advisor applied query and pagination from session storage and clears them", async () => {
  sessionStorage.setItem("billing:returns:advisor:mias", JSON.stringify({applied:{vista:"mias",numero:"79308"},page:2,pageSize:25}));
  vi.mocked(api.listReturns).mockResolvedValue({...page([row]),total:80});
  render(<MemoryRouter><ToastProvider><ReturnsList title="Mis devoluciones" view="mias" detailed={false} statuses={["PENDIENTE"]} actionLabel="Gestionar" onOpen={vi.fn()} /></ToastProvider></MemoryRouter>);
  await waitFor(() => expect(api.listReturns).toHaveBeenCalledWith(expect.objectContaining({vista:"mias",numero:"79308",limit:25,offset:25}),expect.any(AbortSignal)));
  expect(screen.getByLabelText("Número de admisión o transacción")).toHaveValue("79308");
  await userEvent.setup().click(screen.getByRole("button", {name:"Limpiar"}));
  await waitFor(() => expect(sessionStorage.getItem("billing:returns:advisor:mias")).toBeNull());
});

it.each(["REENVIADA", "ACEPTADA", "REEMPLAZADA", "CANCELADA"] as const)("keeps %s return mode read-only", async status => {
  vi.mocked(api.getReturn).mockResolvedValue(detail(status));
  render(<MemoryRouter><ToastProvider><SupportReturnMode id="d1" /></ToastProvider></MemoryRouter>);
  expect(await screen.findByText(/Esta devolución ya no admite cambios/)).toBeVisible();
  expect(screen.queryByLabelText("Seleccionar PDF para HEV")).toBeNull();
  expect(api.uploadReturnCorrection).not.toHaveBeenCalled();
  expect(screen.getByRole("link", { name: "Volver a Mis devoluciones" })).toHaveAttribute("href", expect.stringContaining("devoluciones"));
});

it("returns to Mis devoluciones without creating a return", async () => {
  vi.mocked(api.getReturn).mockResolvedValue(detail("REENVIADA"));
  render(<MemoryRouter><ToastProvider><Location /><SupportReturnMode id="d1" /></ToastProvider></MemoryRouter>);
  await userEvent.setup().click(screen.getByRole("link", { name: "Volver a Mis devoluciones" }));
  expect(screen.getByText("/operaciones/devoluciones")).toBeVisible();
  expect(api.createReturn).not.toHaveBeenCalled();
  expect(api.newReturn).not.toHaveBeenCalled();
});

it("retries a rejected resend without uploading stored corrections again", async () => {
  const user = userEvent.setup();
  const value = detail("PENDIENTE");
  value.soportes = [...lookup.soportes, {...lookup.soportes[0], id:"ldp", tipo_soporte:"LDP"}];
 value.soportes_a_cargar = (["LDP", "CRC", "HEV"] as const).map(tipo_soporte => ({ tipo_soporte, consecutivo: 1 }));
  value.soportes_a_cargar = (["LDP", "CRC", "HEV"] as const).map(tipo_soporte => ({ tipo_soporte, consecutivo: 1 }));
  vi.mocked(api.getReturn).mockResolvedValue(value);
  vi.mocked(api.uploadReturnCorrection).mockResolvedValue({id:"n1",version:2});
  vi.mocked(api.resendReturn).mockRejectedValueOnce(new Error("Reenvío fallido")).mockResolvedValue({id:"d1",estado:"REENVIADA"});
  render(<MemoryRouter><ToastProvider><SupportReturnMode id="d1" /></ToastProvider></MemoryRouter>);
  await assertReturnUploadStructure();
  await user.upload(screen.getByLabelText("Seleccionar PDF para HEV"), pdf("h","hev.pdf"));
  await user.upload(screen.getByLabelText("Seleccionar PDF para LDP"), pdf("l","ldp.pdf"));
  expect(screen.getByRole("button", {name:"Enviar nuevamente"})).toBeDisabled(); // CRC still pending
  await user.upload(screen.getByLabelText("Seleccionar PDF para CRC"), pdf("c","crc.pdf"));
  await user.click(screen.getByRole("button", {name:"Enviar nuevamente"}));
  await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", {name:"Enviar nuevamente"}));
  await user.click(await screen.findByRole("button", {name:"Reintentar reenvío"}));
  await waitFor(() => expect(api.resendReturn).toHaveBeenCalledTimes(2));
  expect(api.uploadReturnCorrection).toHaveBeenCalledTimes(3);
});

it("offers the resend alone when every applicable support is already stored in this cycle", async () => {
  const user = userEvent.setup();
  const value = detail("EN_GESTION", "CORREGIDO");
  value.documentos = (["LDP", "CRC", "HEV"] as const).map((code, index) => ({ id: `c${index}`, tipo_soporte: code, consecutivo: 1, faltante: false, estado: "CORREGIDO" as const,
    versiones: [version(`o${index}`, 1, "ORIGINAL"), { ...version(`n${index}`, 2, "CORRECCION"), nombre_archivo: `${code}_79308_v2.pdf` }] }));
  value.soportes_a_cargar = (["LDP", "CRC", "HEV"] as const).map(tipo_soporte => ({ tipo_soporte, consecutivo: 1 }));
  vi.mocked(api.getReturn).mockResolvedValue(value);
  vi.mocked(api.resendReturn).mockResolvedValue({id:"d1",estado:"REENVIADA"});
  render(<MemoryRouter><ToastProvider><SupportReturnMode id="d1" /></ToastProvider></MemoryRouter>);
  expect(await screen.findByText("LDP_79308_v2.pdf")).toBeVisible();
  await user.click(screen.getByRole("button", {name:"Reenviar soportes ya cargados"}));
  await waitFor(() => expect(api.resendReturn).toHaveBeenCalledWith("d1"));
  expect(api.uploadReturnCorrection).not.toHaveBeenCalled();
});

it("loads the edit draft and submits only the changed observation", async () => {
  const user = userEvent.setup();
  vi.mocked(api.getReturn).mockResolvedValue({...detail("PENDIENTE"), puede_editar:true, puede_reasignar:false, id_asignado:"a1"});
  vi.mocked(api.updateReturn).mockResolvedValue({id:"d1", estado:"PENDIENTE", ciclo:1});
  const saved = vi.fn();
  render(<ToastProvider><AuxiliarCreateDialog open editId="d1" onOpenChange={vi.fn()} onCreated={saved} /></ToastProvider>);
  const observation = await screen.findByLabelText("Observación de la devolución");
  await waitFor(() => expect(observation).toHaveValue("Revisar soportes"));
  expect(screen.queryByText(/^1\. Consultar registro/)).toBeNull();
  expect(screen.getByRole("button", {name:"Quitar Documento ilegible"})).toBeEnabled();
  expect(screen.queryByRole("combobox", {name:"Asesor asignado"})).toBeNull();
  expect(screen.getByRole("button", {name:"Guardar cambios"})).toBeDisabled();
  await user.clear(observation);
  expect(screen.getByRole("button", {name:"Guardar cambios"})).toBeDisabled();
  await user.type(observation, "Nueva observación");
  await user.click(screen.getByRole("button", {name:"Guardar cambios"}));
  await waitFor(() => expect(api.updateReturn).toHaveBeenCalledWith("d1", {observacion:"Nueva observación"}));
  expect(saved).toHaveBeenCalledOnce();
});

it("keeps the edit draft after rejection and blocks duplicate saves", async () => {
  const user = userEvent.setup();
  vi.mocked(api.getReturn).mockResolvedValue({...detail("EN_GESTION"), puede_editar:true, puede_reasignar:true, id_asignado:"a1"});
  vi.mocked(api.listAssignableAdvisors).mockResolvedValue([{id:"a1",nombre:"Juan Perez"},{id:"a2",nombre:"Otra asesora"}]);
  let reject!: (error: Error) => void;
  vi.mocked(api.updateReturn).mockReturnValue(new Promise((_, fail) => {reject = fail;}));
  render(<ToastProvider><AuxiliarCreateDialog open editId="d1" onOpenChange={vi.fn()} onCreated={vi.fn()} /></ToastProvider>);
  const select = await screen.findByRole("combobox", {name:"Asesor asignado"});
  await user.click(select);
  await user.click(await screen.findByRole("option", {name:"Otra asesora"}));
  await user.dblClick(screen.getByRole("button", {name:"Guardar cambios"}));
  expect(api.updateReturn).toHaveBeenCalledExactlyOnceWith("d1", {id_asesor:"a2"});
  expect(screen.getByRole("button", {name:"Guardar cambios"})).toBeDisabled();
  reject(new Error("La devolución ya no admite modificaciones."));
  expect(await screen.findByText("La devolución ya no admite modificaciones.")).toBeVisible();
  expect(select).toHaveValue("Otra asesora");
  expect(screen.getByLabelText("Observación de la devolución")).toHaveValue("Revisar soportes");
  expect(screen.getByRole("button", {name:"Guardar cambios"})).toBeEnabled();
});

it.each(["creadas"] as const)("uses standard detailed columns and eligible icon actions in %s", async view => {
  const user = userEvent.setup();
  vi.mocked(api.listReturns).mockResolvedValue(page([row, {...row,id:"d2",numero:"79309",estado:"PENDIENTE"}, {...row,id:"d3",numero:"79310",estado:"EN_GESTION"}]));
  const open = vi.fn(); const edit = vi.fn();
  render(<MemoryRouter><ToastProvider><ReturnsList title="Resultados" view={view} detailed statuses={["PENDIENTE"]} actionLabel="Consultar" onOpen={open} onEdit={edit} /></ToastProvider></MemoryRouter>);
  await screen.findByRole("button", {name:"Consultar detalle admisión 79308"});
  expect(screen.getAllByRole("columnheader").map(c => c.textContent)).toEqual(["Acciones", "Estado de devolución", "Estado de revisión", "Tipo de registro", "Número", "Número de factura", "Paciente", "Empresa / EPS", "Motivo de devolución", "Fecha de creación", "Asesor responsable", "Auxiliar que registró"]);
  for (const index of [1,6,7,9,10]) {
    expect(screen.getAllByRole("columnheader")[index]).toHaveClass("whitespace-nowrap");
    expect(screen.getAllByRole("row")[1].children[index]).toHaveClass("whitespace-nowrap");
  }
  expect(screen.queryByRole("button", {name:"Editar devolución admisión 79308"})).toBeNull();
  const pencil = screen.queryByRole("button", {name:"Editar devolución admisión 79309"});
  if (view === "creadas") {
    expect(pencil).toBeEnabled();
    expect(screen.getByRole("button", {name:"Editar devolución admisión 79310"})).toBeEnabled();
    await user.click(pencil!); expect(edit).toHaveBeenCalledWith("d2");
  } else expect(pencil).toBeNull();
  const eye = screen.getByRole("button", {name:"Consultar detalle admisión 79308"});
  await user.hover(eye);
  expect(await screen.findByRole("tooltip", {name:"Consultar detalle"})).toBeVisible();
  await user.click(eye); expect(open).toHaveBeenCalledWith("d1");
});

it("auxiliar sees the created returns table and marks the resent ones pending review", async () => {
  mountAux();
  const [table] = await screen.findAllByRole("table", { name: "Resultados" });
  expect(within(table).getByText("Número de factura")).toBeVisible();
  expect(within(table).getByText("Asesor responsable")).toBeVisible();
  expect(within(table).getByText("Pendiente de revisión")).toBeVisible();
  expect(api.listReturns).toHaveBeenCalledWith(expect.objectContaining({ vista: "creadas", limit: 10 }), expect.any(AbortSignal));
  expect(api.listReturns).toHaveBeenCalledWith(expect.objectContaining({ vista: "gestionadas", limit: 10 }), expect.any(AbortSignal));
});

async function fillDraft(user: ReturnType<typeof userEvent.setup>, observation = "Revisar") {
  await user.click(screen.getByRole("combobox", { name: /^Motivos de devolución/ }));
  await user.click(await screen.findByRole("option", { name: "Documento ilegible" }));
  await user.keyboard("{Escape}");
  await user.type(screen.getByLabelText("Observación de la devolución"), observation);
}
/** Shared record pattern: one list of label/value rows, without per-field cards or icons. */
function expectRecordPattern(section: HTMLElement) {
  expect(section.querySelectorAll("dl")).toHaveLength(1);
  expect(section.querySelector("dl")).toHaveClass("@2xl:grid-cols-2");
  expect(section.querySelector("dl svg, dl [data-slot='card']")).toBeNull();
}
async function openCreate(user: ReturnType<typeof userEvent.setup>) {
  vi.mocked(api.lookupReturnRecord).mockResolvedValue(lookup);
  mountAux();
  await user.click(await screen.findByRole("button", { name: "Crear devolución" }));
  await user.click(screen.getByRole("combobox", { name: "Tipo de registro" }));
  await user.click(await screen.findByRole("option", { name: "Admisión" }));
  await user.type(within(screen.getByRole("dialog")).getByLabelText("Número de admisión o transacción"), "79308");
  await user.click(screen.getByRole("button", { name: "Consultar" }));
  await screen.findByText("Fecha del último envío exitoso:");
}
it("shows progressive search, explanatory states and the exact missing requirements", async () => {
  const user = userEvent.setup();
  mountAux();
  await user.click(await screen.findByRole("button", { name: "Crear devolución" }));
  expect(screen.getByText("Consulte el registro y registre los motivos y la observación de la devolución")).toBeVisible();
  expect(screen.getByText("Primero consulte una admisión o transacción para ver su información.")).toBeVisible();
  expect(screen.queryByRole("list", { name: "Progreso" })).toBeNull();
  for (const name of ["Consultar registro", "Información del registro", "Motivo de la devolución"]) expect(screen.getByRole("region", { name })).toBeVisible();
  expect(screen.getByRole("dialog").querySelector('[data-slot="dialog-header"] svg.lucide-undo-2')).not.toBeNull();
  expect(screen.getByRole("button", { name: "Crear devolución" }).querySelector("svg")).not.toBeNull();
  expect(screen.getByRole("region", { name: "Motivo de la devolución" }).querySelectorAll("[data-required]")).toHaveLength(2);
  expect(screen.queryByRole("dialog", { name: "Confirmación de devolución" })).toBeNull();
  expect(screen.getByPlaceholderText("Describa las observaciones y los detalles de la devolución...")).toBeVisible();
  expect(screen.getByRole("button", { name: "Consultar" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Limpiar" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Crear devolución" })).toBeDisabled();
  expect(screen.getByLabelText("Observación de la devolución")).toBeDisabled();
  expect(screen.getByText("0/2000")).toBeVisible();
  await user.type(within(screen.getByRole("dialog")).getByLabelText("Número de admisión o transacción"), "79308");
  expect(screen.getByRole("button", { name: "Consultar" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Limpiar" })).toBeEnabled();
  await user.click(screen.getByRole("combobox", { name: "Tipo de registro" }));
  await user.click(await screen.findByRole("option", { name: "Admisión" }));
  expect(screen.getByRole("button", { name: "Consultar" })).toBeEnabled();
});

it("shows the consulted record with the same pattern as the return detail", async () => {
  const user = userEvent.setup();
  await openCreate(user);
  expectRecordPattern(screen.getByRole("region", { name: "Información del registro" }));
});

it("keeps the reason field as a single fixed-height row with every reason selected", async () => {
  const user = userEvent.setup();
  await openCreate(user);
  const field = screen.getByRole("combobox", { name: /^Motivos de devolución/ });
  await user.click(field);
  await user.click(await screen.findByRole("button", { name: "Seleccionar todas" }));
  expect(field).toHaveAccessibleName("Motivos de devolución: 2 seleccionadas");
  expect(screen.getByRole("option", { name: "Falta firma" })).toHaveAttribute("aria-selected", "true");
  expect(field).not.toHaveClass("data-[size=default]:h-auto");
  const row = screen.getByRole("button", { name: "Quitar Documento ilegible" }).parentElement!.parentElement!;
  expect(row).toHaveClass("flex-nowrap", "overflow-hidden");
});

it("uses wide dialogs for creation and confirmation", async () => {
  const user = userEvent.setup();
  await openCreate(user);
  expect(screen.getByRole("dialog")).toHaveClass("w-[95vw]", "sm:max-w-[min(95vw,1440px)]", "max-h-[calc(100dvh-2rem)]");
  await fillDraft(user);
  await user.click(screen.getByRole("button", { name: "Crear devolución" }));
  const confirmation = await screen.findByRole("dialog", { name: "Confirmación de devolución" });
  expect(confirmation).toHaveClass("w-[90vw]", "sm:max-w-[min(90vw,1200px)]", "max-h-[calc(100dvh-2rem)]");
  for (const name of ["Información del registro", "Motivos de devolución seleccionados", "Observación registrada"]) expect(within(confirmation).getByRole("region", { name })).toBeVisible();
});

it("updates the counter, enables creation and clears the entire draft", async () => {
  const user = userEvent.setup();
  await openCreate(user);
  await user.click(screen.getByRole("combobox", { name: /^Motivos de devolución/ }));
  await user.click(await screen.findByRole("option", { name: "Documento ilegible" }));
  await user.type(screen.getByLabelText("Observación de la devolución"), "   ");
  expect(screen.getByRole("button", { name: "Crear devolución" })).toBeDisabled();
  expect(screen.getByText("3/2000")).toBeVisible();
  await user.type(screen.getByLabelText("Observación de la devolución"), "Revisar");
  expect(screen.getByRole("button", { name: "Crear devolución" })).toBeEnabled();
  expect(screen.getByLabelText("Observación de la devolución")).toHaveAttribute("maxlength", "2000");
  await user.click(screen.getByRole("button", { name: "Limpiar" }));
  expect(within(screen.getByRole("dialog")).getByLabelText("Número de admisión o transacción")).toHaveValue("");
  expect(screen.getByRole("combobox", { name: "Tipo de registro" })).toHaveTextContent("Seleccione...");
  expect(screen.getByLabelText("Observación de la devolución")).toHaveValue("");
  expect(screen.queryByRole("button", { name: "Quitar Documento ilegible" })).toBeNull();
  expect(screen.getByText("Primero consulte una admisión o transacción para ver su información.")).toBeVisible();
  expect(screen.getByRole("button", { name: "Limpiar" })).toBeDisabled();
});

it.each([
  { usuario_envia: null, bloqueo: null },
  { usuario_envia: "Juan Perez", bloqueo: "El registro ya tiene una devolución pendiente." },
])("blocks creation when the record is not ready: %j", async (state) => {
  const user = userEvent.setup();
  await openCreate(user);
  vi.mocked(api.lookupReturnRecord).mockResolvedValue({ ...lookup, ...state });
  await user.click(screen.getByRole("button", { name: "Consultar" }));
  await waitFor(() => expect(api.lookupReturnRecord).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(screen.getByRole("button", { name: "Consultar" })).toBeEnabled());
  if (!state.bloqueo) {
    await user.click(screen.getByRole("combobox", { name: /^Motivos de devolución/ }));
    await user.click(await screen.findByRole("option", { name: "Documento ilegible" }));
    await user.type(screen.getByLabelText("Observación de la devolución"), "Revisar");
    expect(screen.getByText("No se pudo identificar al asesor responsable.")).toBeVisible();
  }
  expect(screen.getByRole("button", { name: "Crear devolución" })).toBeDisabled();
  expect(api.createReturn).not.toHaveBeenCalled();
});

it("clears old results during a new query and prevents duplicate queries", async () => {
  const user = userEvent.setup();
  await openCreate(user);
  let resolve!: (value: ReturnLookup) => void;
  vi.mocked(api.lookupReturnRecord).mockReturnValue(new Promise(done => { resolve = done; }));
  await user.dblClick(screen.getByRole("button", { name: "Consultar" }));
  expect(api.lookupReturnRecord).toHaveBeenCalledTimes(2);
  expect(screen.getByRole("button", { name: "Consultar" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Consultar" })).toHaveAttribute("aria-busy", "true");
  expect(screen.getByText("Primero consulte una admisión o transacción para ver su información.")).toBeVisible();
  resolve(lookup);
  await screen.findByText("Fecha del último envío exitoso:");
});

it("swaps to the confirmation modal and Volver reopens the draft as it was", async () => {
  const user = userEvent.setup();
  await openCreate(user);
  await fillDraft(user, "Borrador");
  await user.click(screen.getByRole("button", { name: "Crear devolución" }));
  const confirmation = await screen.findByRole("dialog", { name: "Confirmación de devolución" });
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
  expect(screen.queryByRole("dialog", { name: "Crear devolución" })).toBeNull();
  for (const text of ["Admisión", "79308", "CC 1059984442", "Sari Alegria", "EPS Norte", "Sin factura", "Documento ilegible", "Borrador"]) expect(confirmation).toHaveTextContent(text);
  await user.click(screen.getByRole("button", { name: "Volver" }));
  expect(await screen.findByRole("dialog", { name: "Crear devolución" })).toBeVisible();
  expect(screen.queryByRole("dialog", { name: "Confirmación de devolución" })).toBeNull();
  expect(within(screen.getByRole("dialog")).getByLabelText("Número de admisión o transacción")).toHaveValue("79308");
  expect(screen.getByRole("combobox", { name: "Tipo de registro" })).toHaveTextContent("Admisión");
  expect(screen.getByText("Fecha del último envío exitoso:")).toBeVisible();
  expect(screen.getByRole("button", { name: "Quitar Documento ilegible" })).toBeVisible();
  expect(screen.getByLabelText("Observación de la devolución")).toHaveValue("Borrador");
  expect(api.lookupReturnRecord).toHaveBeenCalledTimes(1);
  expect(api.createReturn).not.toHaveBeenCalled();
});

it("treats closing the confirmation with Escape as Volver", async () => {
  const user = userEvent.setup();
  await openCreate(user);
  await fillDraft(user, "Borrador");
  await user.click(screen.getByRole("button", { name: "Crear devolución" }));
  await screen.findByRole("dialog", { name: "Confirmación de devolución" });
  await user.keyboard("{Escape}");
  expect(await screen.findByRole("dialog", { name: "Crear devolución" })).toBeVisible();
  expect(screen.getByLabelText("Observación de la devolución")).toHaveValue("Borrador");
});

it("ignores the second click of a double click on Crear devolución", async () => {
  const user = userEvent.setup();
  await openCreate(user);
  await fillDraft(user);
  await user.click(screen.getByRole("button", { name: "Crear devolución" }));
  fireEvent.click(await screen.findByRole("button", { name: "Confirmar devolución" }), { detail: 2 });
  expect(api.createReturn).not.toHaveBeenCalled();
});

it("shows one warning when the backend blocks a record without supports", async () => {
  const user = userEvent.setup();
  await openCreate(user);
  const message = "El registro no tiene soportes enviados que puedan ser revisados.";
  vi.mocked(api.lookupReturnRecord).mockResolvedValue({ ...lookup, soportes: [], fecha_entrega_soportes: null, usuario_envia: null, bloqueo: message });
  await user.click(screen.getByRole("button", { name: "Consultar" }));
  expect(await screen.findByText(message)).toBeVisible();
  expect(screen.getAllByText(message)).toHaveLength(1);
  expect(screen.queryByText("No se pudo identificar al asesor responsable.")).toBeNull();
  expect(screen.getByRole("button", { name: "Crear devolución" })).toBeDisabled();
});

it("shows only the supports warning, not the advisor one, when there are no supports", async () => {
  const user = userEvent.setup();
  await openCreate(user);
  const message = "El registro no tiene soportes enviados que puedan ser revisados.";
  vi.mocked(api.lookupReturnRecord).mockResolvedValue({ ...lookup, soportes: [], fecha_entrega_soportes: null, usuario_envia: null, bloqueo: null });
  await user.click(screen.getByRole("button", { name: "Consultar" }));
  expect(await screen.findByText(message)).toBeVisible();
  expect(screen.getAllByText(message)).toHaveLength(1);
  expect(screen.queryByText("No se pudo identificar al asesor responsable.")).toBeNull();
});

it.each([
  {numero_factura:"F123", message:"Este registro ya está facturado. No es posible registrar una devolución."},
  {soportes:[], message:"El registro no tiene soportes enviados que puedan ser revisados."},
  {fecha_entrega_soportes:null, message:"El registro no tiene soportes enviados que puedan ser revisados."},
])("blocks invalid lookup: $message", async ({message, ...state}) => {
  const user = userEvent.setup();
  await openCreate(user);
  vi.mocked(api.lookupReturnRecord).mockResolvedValue({...lookup,...state});
  await user.click(screen.getByRole("button", {name:"Consultar"}));
  expect(await screen.findByText(message)).toBeVisible();
  expect(screen.getByRole("button", {name:"Crear devolución"})).toBeDisabled();
  expect(api.createReturn).not.toHaveBeenCalled();
});

it("prevents duplicate submissions while creating", async () => {
  const user = userEvent.setup();
  await openCreate(user);
  let resolve!: (value: { id: string }) => void;
  vi.mocked(api.createReturn).mockReturnValue(new Promise(done => { resolve = done; }));
  await user.click(screen.getByRole("combobox", { name: /^Motivos de devolución/ }));
  await user.click(await screen.findByRole("option", { name: "Documento ilegible" }));
  await user.type(screen.getByLabelText("Observación de la devolución"), "Revisar");
  await user.click(screen.getByRole("button", { name: "Crear devolución" }));
  const confirmation = within(screen.getByRole("dialog", { name: "Confirmación de devolución" }));
  await user.dblClick(confirmation.getByRole("button", { name: "Confirmar devolución" }));
  expect(confirmation.getByRole("button", { name: "Registrando…" })).toBeDisabled();
  expect(api.createReturn).toHaveBeenCalledTimes(1);
  resolve({ id: "d2" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it("validates general reasons and observation, then creates exactly one general return", async () => {
  const user = userEvent.setup();
  vi.mocked(api.createReturn).mockResolvedValue({ id: "d2" });
  await openCreate(user);
  expect(screen.queryByText(/Seleccionar soportes a devolver/)).toBeNull();
  expect(screen.queryByRole("checkbox", { name: /^Devolver / })).toBeNull();
  await user.click(screen.getByRole("button", { name: "Crear devolución" }));
  expect(api.createReturn).not.toHaveBeenCalled();
  await user.type(screen.getByLabelText("Observación de la devolución"), "Observación sin motivo");
  await user.click(screen.getByRole("button", { name: "Crear devolución" }));
  expect(api.createReturn).not.toHaveBeenCalled();
  await user.clear(screen.getByLabelText("Observación de la devolución"));
  await user.click(screen.getByRole("combobox", { name: /^Motivos de devolución/ }));
  await user.click(await screen.findByRole("option", { name: "Documento ilegible" }));
  await user.click(screen.getByRole("button", { name: "Crear devolución" }));
  expect(api.createReturn).not.toHaveBeenCalled();
  await user.type(screen.getByLabelText("Observación de la devolución"), "   ");
  await user.click(screen.getByRole("button", { name: "Crear devolución" }));
  expect(api.createReturn).not.toHaveBeenCalled();
  await user.click(screen.getByRole("combobox", { name: /^Motivos de devolución/ }));
  await user.click(await screen.findByRole("option", { name: "Falta firma" }));
  await user.clear(screen.getByLabelText("Observación de la devolución"));
  await user.type(screen.getByLabelText("Observación de la devolución"), " Revisar soportes ");
  await user.click(screen.getByRole("button", { name: "Crear devolución" }));
  await user.click(screen.getByRole("button", { name: "Confirmar devolución" }));

  await waitFor(() => expect(api.createReturn).toHaveBeenCalledTimes(1));
  expect(api.createReturn).toHaveBeenCalledWith({ tipo: "admision", id_registro: "r1", motivos: ["m1", "m2"], observacion: "Revisar soportes" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it("auxiliar reviews a resent return and accepts the correction", async () => {
  const user = userEvent.setup();
  vi.mocked(api.getReturn).mockResolvedValue(detail("REENVIADA", "CORREGIDO"));
  vi.mocked(api.acceptReturn).mockResolvedValue({ id: "d1", estado: "ACEPTADA" });
  mountAux();
  const [consult] = await screen.findAllByRole("button", { name: /Consultar detalle admisión 79308/ });
  await user.click(consult);
  expect(await screen.findByRole("dialog", { name: "Detalle de la devolución" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Aceptar corrección" }));
  await waitFor(() => expect(api.acceptReturn).toHaveBeenCalledWith("d1"));
  const footer = screen.getByRole("dialog").querySelector('[data-slot="dialog-footer"]') as HTMLElement;
  expect(within(footer).getByRole("button", { name: "Nueva devolución" })).toHaveClass("h-(--control-height)");
  expect(within(footer).getByRole("button", { name: "Aceptar corrección" })).toHaveClass("h-(--control-height)");
});

it("advisor consultation links to support delivery without upload controls", async () => {
 vi.mocked(api.getReturn).mockResolvedValue(detail("PENDIENTE"));
 render(<MemoryRouter><ToastProvider><AdvisorReturns openId="d1" /></ToastProvider></MemoryRouter>);
 const manage = await screen.findByRole("button", {name:"Gestionar en Envío de Soportes"});
 expect(manage).toHaveClass("h-(--control-height)");
 expect(manage.closest('[data-slot="dialog-footer"]')).not.toBeNull();
 expect(screen.queryByLabelText("Seleccionar PDF corregido para HEV")).toBeNull();
 expect(api.uploadReturnCorrection).not.toHaveBeenCalled();
});
it("auxiliar creates a new general cycle and retains cycle history", async () => {
 const user = userEvent.setup();
 vi.mocked(api.getReturn).mockResolvedValue(detail("REENVIADA"));
 vi.mocked(api.getReturnHistory).mockResolvedValue([detail("REENVIADA")]);
 vi.mocked(api.newReturn).mockResolvedValue({id:"d2",estado:"PENDIENTE"});
 mountAux();
 await user.click((await screen.findAllByRole("button", {name:/Consultar detalle admisión 79308/}))[0]);
 await user.click(await screen.findByRole("button", {name:"Nueva devolución"}));
 expect(screen.getByRole("button", {name:"Registrar nueva devolución"})).toBeDisabled();
 await user.click(screen.getByRole("combobox", { name: /^Motivos de devolución/ }));
  await user.click(await screen.findByRole("option", { name: "Documento ilegible" }));
 await user.type(screen.getByLabelText("Observación de la devolución"), "Nueva revisión");
 await user.click(screen.getByRole("button", {name:"Registrar nueva devolución"}));
 await waitFor(() => expect(api.newReturn).toHaveBeenCalledWith("d1",{motivos:["m1"],observacion:"Nueva revisión"}));
 await user.click(screen.getByRole("button", {name:"Historial completo"}));
 expect(await screen.findByRole("dialog", {name:"Historial completo"})).toHaveTextContent("Revisar soportes");
});

it("keeps the draft after failure and retries the same general payload", async () => {
 const user = userEvent.setup();
 vi.mocked(api.createReturn).mockRejectedValueOnce(new Error("fallo de creación")).mockResolvedValueOnce({id:"d2"});
 await openCreate(user);
 await user.click(screen.getByRole("combobox", { name: /^Motivos de devolución/ }));
  await user.click(await screen.findByRole("option", { name: "Documento ilegible" }));
 await user.type(screen.getByLabelText("Observación de la devolución"), "Ilegible");
 await user.click(screen.getByRole("button", {name:"Crear devolución"}));
 for (let attempt = 1; attempt <= 2; attempt++) {
   await user.click(screen.getByRole("button", {name:"Confirmar devolución"}));
   await waitFor(() => expect(api.createReturn).toHaveBeenCalledTimes(attempt));
   if (attempt === 1) {
     expect(await within(screen.getByRole("dialog", { name: "Confirmación de devolución" })).findByRole("alert")).toBeVisible();
     expect(screen.getByRole("dialog", { name: "Confirmación de devolución" })).toHaveTextContent("Ilegible");
   }
 }
 expect(vi.mocked(api.createReturn).mock.calls[1][0]).toEqual(vi.mocked(api.createReturn).mock.calls[0][0]);
});

it("uploads sequential corrections, retries only failures and resends only the completed batch", async () => {
 const user = userEvent.setup();
 const value = detail("PENDIENTE");
 value.soportes = [...lookup.soportes, {...lookup.soportes[0], id:"ldp", tipo_soporte:"LDP"}];
 value.soportes_a_cargar = (["LDP", "CRC", "HEV"] as const).map(tipo_soporte => ({ tipo_soporte, consecutivo: 1 }));
 vi.mocked(api.getReturn).mockResolvedValue(value);
 let uploading = false;
 let calls = 0;
 vi.mocked(api.uploadReturnCorrection).mockImplementation(async () => {
   expect(uploading).toBe(false);
   uploading = true;
   await Promise.resolve();
   uploading = false;
   calls += 1;
   if (calls === 2) throw new Error("fallo");
   return {id:"n1",version:2};
 });
 vi.mocked(api.resendReturn).mockResolvedValue({id:"d1",estado:"REENVIADA"});
 render(<MemoryRouter><ToastProvider><SupportReturnMode id="d1" /></ToastProvider></MemoryRouter>);
 await assertReturnUploadStructure();
 await user.upload(screen.getByLabelText("Seleccionar PDF para HEV"), pdf("h","hev.pdf"));
 await user.upload(screen.getByLabelText("Seleccionar PDF para CRC"), pdf("c","crc.pdf"));
 await user.upload(screen.getByLabelText("Seleccionar PDF para LDP"), pdf("l","ldp.pdf"));
 await user.click(screen.getByRole("button", {name:"Enviar nuevamente"}));
 await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", {name:"Enviar nuevamente"}));
 expect(await screen.findByRole("button", {name:"Reintentar crc.pdf"})).toBeEnabled();
 expect(api.uploadReturnCorrection).toHaveBeenCalledTimes(3);
 expect(api.resendReturn).not.toHaveBeenCalled();
 await user.click(screen.getByRole("button", {name:"Reintentar crc.pdf"}));
 await waitFor(() => expect(api.resendReturn).toHaveBeenCalledWith("d1"));
 expect(api.uploadReturnCorrection).toHaveBeenCalledTimes(4);
 expect(api.uploadReturnCorrection).toHaveBeenLastCalledWith("d1","CRC",expect.any(File), undefined);
});
it("shows a long observation in the full-width confirmation with expand and collapse", async () => {
  const user = userEvent.setup();
  await openCreate(user);
  await user.click(screen.getByRole("combobox", { name: /^Motivos de devolución/ }));
  await user.click(await screen.findByRole("option", { name: "Documento ilegible" }));
  await user.keyboard("{Escape}");
  const long = "Observación extensa ".repeat(30).trim();
  fireEvent.change(screen.getByLabelText("Observación de la devolución"), { target: { value: long } });
  await user.click(screen.getByRole("button", { name: "Crear devolución" }));
  const summary = await screen.findByRole("dialog", { name: "Confirmación de devolución" });
  expect(within(summary).getByText("Documento ilegible")).toHaveAttribute("data-slot", "badge");
  const text = within(summary).getByText(long);
  expect(text).toHaveClass("line-clamp-3");
  await user.click(within(summary).getByRole("button", { name: "Ver observación completa" }));
  expect(text).not.toHaveClass("line-clamp-3");
  await user.click(within(summary).getByRole("button", { name: "Ver menos" }));
  expect(text).toHaveClass("line-clamp-3");
});

it("filters reasons with the internal search and supports select all and clear", async () => {
  const user = userEvent.setup();
  await openCreate(user);
  const picker = screen.getByRole("combobox", { name: /^Motivos de devolución/ });
  await user.click(picker);
  await user.type(await screen.findByRole("combobox", { name: "Buscar en Motivos de devolución" }), "firma");
  expect(screen.queryByRole("option", { name: "Documento ilegible" })).toBeNull();
  expect(screen.getByRole("option", { name: "Falta firma" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Seleccionar todas" }));
  expect(picker).toHaveAccessibleName("Motivos de devolución: 2 seleccionadas");
  await user.click(screen.getByRole("button", { name: "Quitar todas" }));
  expect(picker).toHaveAccessibleName("Motivos de devolución: 0 seleccionadas");
});

it("removes a chosen reason from the options and submits only the remaining reason after removal", async () => {
  const user = userEvent.setup();
  vi.mocked(api.createReturn).mockResolvedValue({ id: "d2" });
  await openCreate(user);
  const picker = screen.getByRole("combobox", { name: /^Motivos de devolución/ });
  expect(picker).toHaveTextContent("Seleccione uno o más motivos");
  await user.click(picker);
  await user.click(await screen.findByRole("option", { name: "Documento ilegible" }));
  await user.click(await screen.findByRole("option", { name: "Falta firma" }));
  expect(picker).toHaveTextContent("Documento ilegible");
  expect(picker).toHaveTextContent("Falta firma");
  expect(screen.queryByRole("list", { name: "Motivos seleccionados" })).toBeNull();
  await user.click(screen.getByRole("button", { name: "Quitar Documento ilegible" }));
  expect(screen.queryByRole("button", { name: "Quitar Documento ilegible" })).toBeNull();
  expect(screen.getByRole("button", { name: "Quitar Falta firma" })).toBeVisible();
  await user.type(screen.getByLabelText("Observación de la devolución"), "Revisar firma");
  await user.click(screen.getByRole("button", { name: "Crear devolución" }));
  await user.click(screen.getByRole("button", { name: "Confirmar devolución" }));
  await waitFor(() => expect(api.createReturn).toHaveBeenCalledTimes(1));
  expect(api.createReturn).toHaveBeenCalledWith({ tipo: "admision", id_registro: "r1", motivos: ["m2"], observacion: "Revisar firma" });
});

it("shows missing supports, deduplicates current supports and preserves full read-only text", () => {
  const value = detail("PENDIENTE");
  value.soportes = [lookup.soportes[0], lookup.soportes[0]];
  value.tipos_faltantes = ["CRC", "CRC"];
  value.paciente = "";
  value.observacion = "Primera línea\nSegunda línea con todos los detalles";
  render(<><ReturnSummary detail={value} /><RecordInformation detail={value} /><ReturnReasons detail={value} /></>);
  expect(screen.getByText("Ciclo 1")).toHaveAttribute("data-slot", "badge");
  expect(screen.getAllByText(formatDateTime(value.fecha_creacion), { exact: false }).length).toBeGreaterThan(0);
  expect(screen.getAllByText("Sin información")[0]).toBeVisible();
  expect(screen.getByText("Sin factura")).toBeVisible();
  expect(screen.getByText(/Primera línea/).textContent).toBe(value.observacion);
  expect(screen.getByText(/Primera línea/)).toHaveClass("whitespace-pre-wrap", "break-words");
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByRole("checkbox")).toBeNull();
});

it("maps only real timeline actions, preserves unknown actions and explains an empty trace", () => {
  const actions = ["CREADA", "EN_GESTION", "CORRECCION_CARGADA", "REENVIADA", "ACEPTADA", "NUEVA_DEVOLUCION", "CERRADA", "OTRA_ACCION"];
  const { rerender } = render(<EventTimeline events={actions.map((accion, i) => ({ id: String(i), accion, detalle: null, usuario: "Responsable", fecha: row.fecha_creacion }))} />);
  const list = screen.getByRole("list");
  expect(within(list).getAllByRole("listitem")).toHaveLength(8);
  for (const label of ["Devolución creada", "Devolución en gestión", "Corrección cargada", "Soportes reenviados", "Corrección aceptada", "Nueva devolución registrada", "Devolución cerrada (histórico)", "OTRA_ACCION"]) expect(within(list).getByText(label)).toBeVisible();
  for (const status of ["Pendiente", "En gestión", "Reenviada", "Aceptada"]) expect(within(list).getByText(status)).toHaveAttribute("data-slot", "badge");
  expect(within(list).getAllByText(/Responsable/)).toHaveLength(8);
  expect(list).toHaveTextContent(formatDateTime(row.fecha_creacion));
  rerender(<EventTimeline events={[]} />);
  expect(screen.queryByRole("list")).toBeNull();
  expect(screen.getByText("No hay eventos registrados para esta devolución.")).toBeVisible();
});

async function assertReturnUploadStructure() {
  const information = await screen.findByLabelText("Información del registro");
  expect(Array.from(information.querySelectorAll("dt"), node => node.textContent)).toEqual([
    "Tipo de registro:", "Número:", "Paciente:", "Documento de identificación:", "Empresa / EPS:", "Número de factura:",
    "Estado de origen:", "Estado de devolución:", "Número de ciclo:", "Usuario que realizó la devolución:", "Asesor asignado:", "Fecha de devolución:",
  ]);
  const reasons = screen.getByLabelText("Motivos y observación de la devolución");
  expect(within(reasons).getByText("Documento ilegible")).toHaveAttribute("data-slot", "badge");
  expect(within(reasons).getByText("Revisar soportes")).toHaveClass("whitespace-pre-wrap", "break-words");
  const support = screen.getByRole("region", { name: /^HEV –/ });
  expect(within(support).queryByText("HEV_79308.pdf")).toBeNull(); // previous cycle: not received
  expect(within(support).queryByText("Archivo recibido")).toBeNull();
  expect(screen.queryByRole("table", { name: "Soportes actuales" })).toBeNull();
}

it("lets the creator accept a resent correction (readOnly=false)", async () => {
 vi.mocked(api.getReturn).mockResolvedValue({...detail("REENVIADA"),es_propia:true});
 render(<ToastProvider><AuxiliarDetailDialog id="d1" onClose={() => {}} onChanged={() => {}} /></ToastProvider>);
 const accept = await screen.findByRole("button",{name:"Aceptar corrección"});
 expect(accept).toBeEnabled();
 await userEvent.setup().click(accept);
 expect(api.acceptReturn).toHaveBeenCalledWith("d1");
 expect(screen.queryByText("No puedes gestionar una devolución que creaste")).toBeNull();
});

it("masks creator in detailed list, detail, record information and history while preserving cycles", async () => {
 roles = ["AUX_ASESORES", "OTHER"];
 const value = detail("REENVIADA");
 vi.mocked(api.getReturn).mockResolvedValue(value);
 vi.mocked(api.getReturnHistory).mockResolvedValue([{ ...value, id: "d2", ciclo: 2 }, value]);
 const user = userEvent.setup(); mountAux();
 await user.click((await screen.findAllByRole("button", { name: /Consultar detalle admisión 79308/ }))[0]);
 expect(screen.queryByRole("columnheader", { name: "Auxiliar que registró" })).toBeNull();
 expect(screen.queryByText("Información del creador")).toBeNull();
 expect(screen.queryByText("Usuario que realizó la devolución")).toBeNull();
 expect(screen.getByRole("heading", { name: "Motivos de devolución" }).closest("section")?.parentElement).not.toHaveClass("md:grid-cols-2");
 await user.click(screen.getByRole("button", { name: "Historial completo" }));
 const history = await screen.findByRole("dialog", { name: "Historial completo" });
 for (const tab of within(history).getAllByRole("tab")) {
 await user.click(tab);
 const panel = within(within(history).getByRole("tabpanel"));
 expect(panel.getAllByRole("heading", {level:3}).map(h=>h.textContent)).toEqual(["Información del registro", "Motivos de devolución", "Observaciones del registro", "Documentos corregidos / enviados en este ciclo", "Resultado del ciclo"]);
 expect(panel.queryByText(/Usuario que realizó la devolución/)).toBeNull();
 }
 expect(within(history).queryByText("Usuario que realizó la devolución")).toBeNull();
 const back = within(history.querySelector('[data-slot="dialog-footer"]') as HTMLElement).getByRole("button", {name:"Volver al detalle"});
 expect(back).toHaveClass("h-(--control-height)");
 await user.click(back); await user.click(screen.getByRole("button", {name:"Historial completo"}));
 expect(api.getReturnHistory).toHaveBeenCalledTimes(1);
 cleanup(); render(<RecordInformation detail={value} />);
 expect(screen.queryByText("Usuario que realizó la devolución")).toBeNull();
});

it.each([{ assignedRoles: ["AUX_ASESORES"], visible: false }, { assignedRoles: ["OTHER"], visible: true }, { assignedRoles: undefined, visible: true }])("controls detailed creator column for $assignedRoles", async ({assignedRoles, visible}) => {
 roles = assignedRoles;
 render(<MemoryRouter><ReturnsList title="Devoluciones" view="creadas" detailed statuses={["REENVIADA"]} actionLabel="Consultar" onOpen={()=>{}} /></MemoryRouter>);
 await screen.findByText("Sari Alegria");
 expect(Boolean(screen.queryByRole("columnheader", {name:"Auxiliar que registró"}))).toBe(visible);
 if(visible) expect(screen.getByText("Ana Aux")).toBeVisible();
});

it("preserves history messages, document viewing, results, final status and close semantics", async () => {
 const user = userEvent.setup(), onClose = vi.fn(), onBack = vi.fn(), onView = vi.fn();
 const props = {open:true,onClose,onBack,onView};
 const {rerender} = render(<ReturnHistoryDialog {...props} cycles={null} />);
 expect(screen.getByText("Cargando historial…")).toBeVisible();
 rerender(<ReturnHistoryDialog {...props} cycles={[]} />);
 expect(screen.getByText("No hay ciclos registrados.")).toBeVisible();
 const value = {...detail("ACEPTADA"), creada_por:null, creada_por_id:null, id_creador:null, resultado_revision:"Revisión completa"};
 rerender(<ReturnHistoryDialog {...props} cycles={[{...value,id:"empty",ciclo:2,documentos:[]},value]} />);
 expect(screen.getAllByRole("tab").map(tab => tab.textContent)).toEqual(["Ciclo 1","Ciclo 2"]);
 const panel = () => within(screen.getByRole("tabpanel"));
 expect(panel().getByText("Revisión completa")).toBeVisible();
 expect(panel().getAllByText("Aceptada").length).toBeGreaterThan(0);
 expect(screen.queryByText(/null|undefined/)).toBeNull();
 await user.click(panel().getAllByRole("button",{name:"Ver HEV_79308_v1.pdf"})[0]);
 expect(onView).toHaveBeenCalledWith("v1");
 await user.click(screen.getByRole("tab", { name: "Ciclo 2" }));
 expect(panel().getByText("No hay documentos registrados en este ciclo.")).toBeVisible();
 expect(panel().getByText("Estado final:")).toBeVisible();
 expect(panel().queryByRole("button",{name:"Ver HEV_79308_v1.pdf"})).toBeNull();
 await user.click(screen.getByRole("button",{name:"Volver al detalle"}));
 expect(onBack).toHaveBeenCalledTimes(1);
 expect(onClose).not.toHaveBeenCalled();
 await user.keyboard("{Escape}");
 expect(onClose).toHaveBeenCalledTimes(1);
});

it.each([["AuxiliarDetailDialog", AuxiliarDetailDialog]] as const)("hides traceability without the permission (%s)", async (_n, Dialog) => {
 denied = ["facturacion.devoluciones.trazabilidad"];
 try {
  vi.mocked(api.getReturn).mockResolvedValue(detail("REENVIADA"));
  render(<ToastProvider><Dialog id="d1" onClose={() => {}} onChanged={() => {}} /></ToastProvider>);
  await screen.findByRole("button",{name:"Aceptar corrección"});
  expect(screen.queryByText("Trazabilidad del proceso")).toBeNull();
  expect(screen.queryByRole("button",{name:"Historial completo"})).toBeNull();
 } finally { denied = []; }
});
