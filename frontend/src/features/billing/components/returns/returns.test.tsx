// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/shared/toast/toast-provider";
import * as api from "../../api/returns-api";
import type { ReturnDetail, ReturnLookup, ReturnPage, ReturnRow } from "../../return-types";
import { AdvisorReturns } from "./advisor-returns";
import { AuxiliarReturns } from "./auxiliar-returns";

vi.mock("../../api/returns-api");

const row: ReturnRow = {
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
  ...row, estado, motivo: null, id_anterior: null, resultado_revision: null, eventos: [{ id: "e1", accion: "CREADA", detalle: null, fecha: "2026-12-01T13:00:00Z", usuario: "Ana Aux" }],
  documentos: [
    { id: "x1", tipo_soporte: "HEV", faltante: false, motivo: "Ilegible", observacion: "HEV ilegible", estado: docStatus, versiones: [version("v1", 1, "ORIGINAL")] },
    { id: "x2", tipo_soporte: "CRC", faltante: false, motivo: null, observacion: "Falta firma", estado: docStatus, versiones: [version("v2", 1, "ORIGINAL")] },
  ],
});
const pdf = (tag: string, name: string) => new File([`%PDF-1.4 ${tag}\n%%EOF\n`], name, { type: "application/pdf" });

function mountAux() {
  return render(<ToastProvider><AuxiliarReturns openId={null} /></ToastProvider>);
}

beforeEach(() => {
  vi.mocked(api.listReturns).mockResolvedValue(page([row]));
  vi.mocked(api.listReturnReasons).mockResolvedValue([]);
});
afterEach(() => { cleanup(); vi.resetAllMocks(); });

it("auxiliar sees the created returns table and marks the resent ones pending review", async () => {
  mountAux();
  const [table] = await screen.findAllByRole("table", { name: "Resultados" });
  expect(within(table).getByText("Número de factura")).toBeVisible();
  expect(within(table).getByText("Asignado a")).toBeVisible();
  expect(within(table).getByText("Pendiente de revisión")).toBeVisible();
  expect(api.listReturns).toHaveBeenCalledWith(expect.objectContaining({ vista: "creadas", limit: 10 }), expect.any(AbortSignal));
  expect(api.listReturns).toHaveBeenCalledWith(expect.objectContaining({ vista: "historial", limit: 10 }), expect.any(AbortSignal));
});

it("auxiliar cannot confirm a return while a selected document has no observation", async () => {
  const user = userEvent.setup();
  vi.mocked(api.lookupReturnRecord).mockResolvedValue(lookup);
  vi.mocked(api.createReturn).mockResolvedValue({ id: "d2" });
  mountAux();
  await user.click(await screen.findByRole("button", { name: "Crear devolución" }));
  await user.click(screen.getByRole("combobox", { name: "Tipo de registro" }));
  await user.click(await screen.findByRole("option", { name: "Admisión" }));
  await user.type(within(screen.getByRole("dialog")).getByLabelText("Número de admisión o transacción"), "79308");
  await user.click(screen.getByRole("button", { name: "Consultar" }));
  await user.click(await screen.findByRole("checkbox", { name: "Devolver HEV" }));
  await user.click(screen.getByRole("checkbox", { name: "Devolver CRC" }));
  await user.click(screen.getByLabelText("Observación de HEV"));
  await user.paste("Ilegible");
  await user.click(screen.getByLabelText("Motivo general de la devolución"));
  await user.paste("Soportes ilegibles");
  await user.click(screen.getByRole("button", { name: "Revisar y confirmar" }));
  expect(screen.getByText(/registre la observación de cada uno/)).toBeVisible();
  expect(api.createReturn).not.toHaveBeenCalled();
  await user.click(screen.getByLabelText("Observación de CRC"));
  await user.paste("Falta firma");
  await user.click(screen.getByRole("button", { name: "Revisar y confirmar" }));
  await user.click(await screen.findByRole("button", { name: "Confirmar devolución" }));
  await waitFor(() => expect(api.createReturn).toHaveBeenCalledTimes(1));
  expect(api.createReturn).toHaveBeenCalledWith({
    tipo: "admision", id_registro: "r1", motivo_general: "Soportes ilegibles", id_motivo: undefined,
    documentos: [
      { id_soporte: "s0", id_motivo: undefined, observacion: "Ilegible" },
      { id_soporte: "s2", id_motivo: undefined, observacion: "Falta firma" },
    ],
  });
});

it("auxiliar reviews a resent return and accepts the correction", async () => {
  const user = userEvent.setup();
  vi.mocked(api.getReturn).mockResolvedValue(detail("REENVIADA", "CORREGIDO"));
  vi.mocked(api.acceptReturn).mockResolvedValue({ id: "d1", estado: "ACEPTADA" });
  mountAux();
  const [consult] = await screen.findAllByRole("button", { name: /Consultar admisión 79308/ });
  await user.click(consult);
  expect((await screen.findAllByText(/Archivo original: HEV_79308_v1.pdf/))[0]).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Aceptar corrección" }));
  await waitFor(() => expect(api.acceptReturn).toHaveBeenCalledWith("d1"));
  expect(screen.getByRole("button", { name: "Nueva devolución" })).toBeVisible();
});

it("advisor lists only the compact columns and sees only returned documents", async () => {
  const user = userEvent.setup();
  vi.mocked(api.listReturns).mockResolvedValue(page([{ ...row, estado: "PENDIENTE" }]));
  vi.mocked(api.getReturn).mockResolvedValue(detail("PENDIENTE"));
  render(<ToastProvider><AdvisorReturns openId={null} /></ToastProvider>);
  const [table] = await screen.findAllByRole("table", { name: "Resultados" });
  expect(within(table).queryByText("Asignado a")).not.toBeInTheDocument();
  await user.click(within(table).getByRole("button", { name: /Gestionar admisión 79308/ }));
  const list = await screen.findByRole("list", { name: "Documentos devueltos" });
  expect(within(list).getAllByText(/^Motivo:/)).toHaveLength(2);
  expect(screen.queryByLabelText("Seleccionar PDF corregido para PDX")).not.toBeInTheDocument();
});

it("advisor cannot resend until every returned document has a file, then retries only the failed one", async () => {
  const user = userEvent.setup();
  vi.mocked(api.listReturns).mockResolvedValue(page([{ ...row, estado: "PENDIENTE" }]));
  vi.mocked(api.getReturn).mockResolvedValueOnce(detail("PENDIENTE")).mockResolvedValue(detail("EN_GESTION", "CORREGIDO"));
  vi.mocked(api.uploadCorrection).mockResolvedValueOnce({ id: "n1", version: 2 }).mockRejectedValueOnce(new Error("fallo")).mockResolvedValue({ id: "n2", version: 2 });
  vi.mocked(api.resendReturn).mockResolvedValue({ id: "d1", estado: "REENVIADA" });
  render(<ToastProvider><AdvisorReturns openId="d1" /></ToastProvider>);
  await screen.findByRole("list", { name: "Documentos devueltos" });
  await user.upload(screen.getByLabelText("Seleccionar PDF corregido para HEV"), pdf("h", "hev.pdf"));
  await user.click(screen.getByRole("checkbox", { name: /Confirmo que los documentos/ }));
  expect(screen.getByRole("button", { name: "Enviar nuevamente" })).toBeDisabled();
  expect(api.uploadCorrection).not.toHaveBeenCalled();
  await user.upload(screen.getByLabelText("Seleccionar PDF corregido para CRC"), pdf("c", "crc.pdf"));
  await user.click(screen.getByRole("button", { name: "Enviar nuevamente" }));
  await waitFor(() => expect(api.uploadCorrection).toHaveBeenCalledTimes(2));
  expect(api.resendReturn).not.toHaveBeenCalled();
  await user.click(await screen.findByRole("button", { name: /Reintentar/ }));
  await waitFor(() => expect(api.resendReturn).toHaveBeenCalledWith("d1"));
  expect(api.uploadCorrection).toHaveBeenCalledTimes(3);
  expect(api.uploadCorrection).toHaveBeenLastCalledWith("d1", "x2", expect.any(File));
});
