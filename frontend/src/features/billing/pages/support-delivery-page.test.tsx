// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HelmetProvider } from "react-helmet-async";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/shared/toast/toast-provider";
import { ApiError } from "@/lib/http/api-error";
import * as api from "../api/supports-api";
import type { SupportRecord } from "../support-types";
import SupportDeliveryPage from "./support-delivery-page";

const { hasPermission } = vi.hoisted(() => ({ hasPermission: vi.fn() }));
vi.mock("@/features/auth/use-auth", () => ({ useAuth: () => ({ hasPermission }) }));
vi.mock("../api/supports-api");

const record: SupportRecord = {
  id: "r1", tipo: "admision", numero: "79307", fecha: "2026-12-01T13:00:00Z", numero_factura: null, empresa: "EPS Norte",
  tipo_documento: "CC", numero_documento: "1059984442", paciente: "Sari Alegria", estado_origen: "ABIERTO",
  estado_gestion: "Pendiente", fecha_entrega_soportes: null, usuario_envia: null, elegible: true, motivo_no_elegible: null,
  limite_bytes: 20 * 1024 * 1024, soportes: [],
};
const pdf = (tag = "a", name = "hev.pdf") => new File([`%PDF-1.4 ${tag}\n%%EOF\n`], name, { type: "application/pdf" });

function mount() {
  return render(<HelmetProvider><ToastProvider><SupportDeliveryPage /></ToastProvider></HelmetProvider>);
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
  vi.mocked(api.getSupportRecord).mockResolvedValue(record);
});
afterEach(() => { cleanup(); vi.resetAllMocks(); });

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
  expect(await screen.findByRole("heading", { name: "Admisión 79307" })).toBeVisible();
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
  expect(screen.queryByRole("heading", { name: /Admisión 79307/ })).not.toBeInTheDocument();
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
  await screen.findByRole("heading", { name: "Admisión 79307" });
  await user.upload(screen.getByLabelText("Seleccionar PDF para HEV"), new File(["PK zip"], "fake.pdf", { type: "application/pdf" }));
  expect(await screen.findByText("El contenido no corresponde a un PDF válido.")).toBeVisible();
  expect(screen.getByRole("button", { name: "Enviar soportes" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Quitar fake.pdf" }));
  expect(screen.queryByText("fake.pdf")).not.toBeInTheDocument();
});

it("confirms, sends once, refreshes the record and reports success", async () => {
  const user = userEvent.setup();
  vi.mocked(api.uploadSupport).mockResolvedValue({ id: "s1", nombre_archivo: "HEV_79307.pdf" });
  const sent = { ...record, estado_gestion: "Entregado", elegible: false, usuario_envia: "Ana Perez",
    soportes: [{ id: "s1", tipo_soporte: "HEV", consecutivo: 1, nombre_archivo: "HEV_79307.pdf", tamano_bytes: 30, fecha_envio: "2026-12-02T10:00:00Z", usuario_envia: "Ana Perez" }] } as SupportRecord;
  mount();
  await search(user);
  await screen.findByRole("heading", { name: "Admisión 79307" });
  vi.mocked(api.getSupportRecord).mockResolvedValueOnce(record).mockResolvedValue(sent);
  await user.upload(screen.getByLabelText("Seleccionar PDF para HEV"), pdf());
  await attachMandatory(user);
  await user.click(screen.getByRole("button", { name: "Enviar soportes" }));
  const dialog = await screen.findByRole("alertdialog");
  expect(within(dialog).getByText(/HEV: hev\.pdf/)).toBeVisible();
  await user.click(within(dialog).getByRole("button", { name: "Enviar" }));
  await waitFor(() => expect(api.uploadSupport).toHaveBeenCalledTimes(3));
  expect(api.uploadSupport).toHaveBeenCalledWith("admision", "r1", "HEV", expect.any(File));
  expect(await screen.findByText("Los soportes fueron enviados y almacenados correctamente.")).toBeVisible();
  expect(await screen.findByText(/Ana Perez/)).toBeVisible();
});

it("never reports success when the backend rejects the upload", async () => {
  const user = userEvent.setup();
  vi.mocked(api.uploadSupport).mockRejectedValue(new ApiError(503, "El almacenamiento de soportes no está disponible.", null));
  mount();
  await search(user);
  await screen.findByRole("heading", { name: "Admisión 79307" });
  await user.upload(screen.getByLabelText("Seleccionar PDF para HEV"), pdf());
  await attachMandatory(user);
  await user.click(screen.getByRole("button", { name: "Enviar soportes" }));
  await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Enviar" }));
  expect(await screen.findAllByText("El almacenamiento de soportes no está disponible.")).not.toHaveLength(0);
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
  await screen.findByRole("heading", { name: "Admisión 79307" });
  await user.click(screen.getByRole("button", { name: "Limpiar" }));
  expect(screen.queryByRole("heading", { name: "Admisión 79307" })).not.toBeInTheDocument();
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
  await screen.findByRole("heading", { name: "Admisión 79307" });
  await user.upload(screen.getByLabelText("Seleccionar PDF para CRC"), pdf("c", "crc.pdf"));
  await user.upload(screen.getByLabelText("Seleccionar PDF para LDP"), pdf("l", "ldp.pdf"));
  await user.upload(screen.getByLabelText("Seleccionar PDF para HAM"), pdf("h", "ham.pdf"));
  await user.click(screen.getByRole("button", { name: "Enviar soportes" }));
  await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Enviar" }));
  expect(await screen.findAllByText("El PDF está incompleto o dañado.")).not.toHaveLength(0);
  expect(api.uploadSupport).toHaveBeenCalledTimes(3);
  expect(api.deliverSupports).not.toHaveBeenCalled();
  // Retry: only the failed CRC goes again; then the batch is closed once.
  vi.mocked(api.uploadSupport).mockClear();
  vi.mocked(api.uploadSupport).mockResolvedValue({ id: "CRC", nombre_archivo: "CRC.pdf" });
  await user.click(screen.getByRole("button", { name: "Enviar soportes" }));
  const dialog = await screen.findByRole("alertdialog");
  expect(within(dialog).getByText(/CRC: crc\.pdf/)).toBeVisible();
  expect(within(dialog).queryByText(/LDP/)).not.toBeInTheDocument();
  await user.click(within(dialog).getByRole("button", { name: "Enviar" }));
  await waitFor(() => expect(api.deliverSupports).toHaveBeenCalledTimes(1));
  expect(api.uploadSupport).toHaveBeenCalledTimes(1);
  expect(api.uploadSupport).toHaveBeenCalledWith("admision", "r1", "CRC", expect.any(File));
});

it("binds files to the selected record without repeating admission and patient in the upload", async () => {
  const user = userEvent.setup();
  vi.mocked(api.uploadSupport).mockResolvedValue({ id: "s1", nombre_archivo: "HEV_79307.pdf" });
  vi.mocked(api.deliverSupports).mockResolvedValue(undefined as never);
  mount();
  await search(user);
  await screen.findByRole("heading", { name: "Admisión 79307" });
  expect(screen.queryByLabelText("Contexto de la carga")).not.toBeInTheDocument();
  await user.upload(screen.getByLabelText("Seleccionar PDF para HEV"), pdf());
  await attachMandatory(user);
  await user.click(screen.getByRole("button", { name: "Enviar soportes" }));
  await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Enviar" }));
  await waitFor(() => expect(api.uploadSupport).toHaveBeenCalledWith("admision", "r1", "HEV", expect.any(File)));
  const card = screen.getByRole("region", { name: /^HEV –/ });
  expect(await within(card).findByText("Enviado y almacenado correctamente.")).toBeVisible();
  expect(within(card).getByText("Cargado correctamente", { selector: "[data-slot=badge]" })).toBeVisible();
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
  await screen.findByRole("heading", { name: "Admisión 79307" });
  for (const [type, name] of [["CRC", "crc.pdf"], ["TAP", "tap.pdf"], ["LDP", "ldp.pdf"]]) await user.upload(screen.getByLabelText(`Seleccionar PDF para ${type}`), pdf(type, name));
  await user.click(screen.getByRole("button", { name: "Enviar soportes" }));
  await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Enviar" }));
  expect(await screen.findByRole("button", { name: "Reintentar crc.pdf" })).toBeEnabled();
  expect(api.uploadSupport).toHaveBeenCalledTimes(3);
  expect(api.deliverSupports).not.toHaveBeenCalled();
  // Retry CRC only: it now succeeds, but TAP is still failed, so the record is not delivered yet.
  vi.mocked(api.uploadSupport).mockClear();
  vi.mocked(api.uploadSupport).mockResolvedValue({ id: "x", nombre_archivo: "x.pdf" });
  await user.click(screen.getByRole("button", { name: "Reintentar crc.pdf" }));
  await waitFor(() => expect(api.uploadSupport).toHaveBeenCalledTimes(1));
  expect(api.uploadSupport).toHaveBeenCalledWith("admision", "r1", "CRC", expect.any(File));
  expect(api.deliverSupports).not.toHaveBeenCalled();
  // Retry the last failed file: the batch is complete and the record is delivered once.
  await user.click(await screen.findByRole("button", { name: "Reintentar tap.pdf" }));
  await waitFor(() => expect(api.deliverSupports).toHaveBeenCalledTimes(1));
  expect(api.uploadSupport).toHaveBeenCalledTimes(2);
  expect(api.uploadSupport).toHaveBeenLastCalledWith("admision", "r1", "TAP", expect.any(File));
});

it("shows the initial empty state until a record is found, then hides it", async () => {
  const user = userEvent.setup();
  mount();
  expect(screen.getByText("Busque un registro para cargar soportes")).toBeVisible();
  expect(screen.getByText(/Seleccione el tipo de registro e ingrese el número de admisión o transacción para consultar la información y cargar los soportes/)).toBeVisible();
  await search(user);
  await screen.findByRole("heading", { name: "Admisión 79307" });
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
  expect(await screen.findByRole("heading", { name: "Admisión 79307" })).toBeVisible();
  expect(api.searchSupportRecord).toHaveBeenCalledTimes(2);
});

it("shows only LDP, OPF and PDX for a transaction", async () => {
  const user = userEvent.setup();
  vi.mocked(api.searchSupportRecord).mockResolvedValue({ ...record, tipo: "transaccion", numero: "277923" });
  mount();
  await user.click(screen.getByRole("combobox", { name: "Tipo de registro" }));
  await user.click(await screen.findByRole("option", { name: "Transacción" }));
  await user.type(screen.getByLabelText("Número de admisión o transacción"), "277923");
  await user.click(screen.getByRole("button", { name: "Consultar" }));
  await screen.findByRole("heading", { name: "Transacción 277923" });
  const titles = screen.getAllByRole("region", { name: / – / }).map((node) => node.getAttribute("aria-label")?.split(" – ")[0]);
  expect(titles).toEqual(["LDP", "OPF", "PDX"]);
  expect(screen.queryByLabelText("Seleccionar PDF para CRC")).not.toBeInTheDocument();
});

it("does not allow sending until every mandatory support is attached", async () => {
  const user = userEvent.setup();
  mount();
  await search(user);
  await screen.findByRole("heading", { name: "Admisión 79307" });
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
  await screen.findByRole("heading", { name: "Admisión 79307" });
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
  await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Enviar" }));
  await waitFor(() => expect(vi.mocked(api.uploadSupport).mock.calls.filter((call) => call[2] === "OTROS")).toHaveLength(3));
});

it("states format and size once and cancels extra OTROS cards (empty at once, with a file after confirming)", async () => {
  const user = userEvent.setup();
  mount();
  await search(user);
  await screen.findByRole("heading", { name: "Admisión 79307" });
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
