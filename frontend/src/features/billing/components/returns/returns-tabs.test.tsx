// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/shared/toast/toast-provider";
import ReturnsPage from "../../pages/returns-page";
import * as api from "../../api/returns-api";

let permissions: string[] = [];
vi.mock("@/features/auth/use-auth", () => ({ useAuth: () => ({ hasPermission: (p: string) => permissions.includes(p) }) }));
vi.mock("../../api/returns-api", async (importOriginal) => ({ ...await importOriginal<typeof api>(), listReturns: vi.fn(), getReturnCounts: vi.fn(), listReturnAdvisors: vi.fn(), getReturn: vi.fn(), acceptReturn: vi.fn(), closeReturn: vi.fn() }));
const create = "facturacion.devoluciones.crear", correct = "facturacion.devoluciones.corregir";
beforeEach(() => {
  vi.mocked(api.listReturns).mockResolvedValue({ items: [], total: 0, limit: 10, offset: 0 });
  vi.mocked(api.getReturnCounts).mockResolvedValue({ creadas: 12, historial: 3, mias: 7, gestionadas: 4 });
  vi.mocked(api.listReturnAdvisors).mockResolvedValue([{ id: "a1", nombre: "Advisor One" }]);
});
afterEach(() => { cleanup(); vi.resetAllMocks(); });
function mount() { render(<MemoryRouter><ToastProvider><ReturnsPage /></ToastProvider></MemoryRouter>); }
it.each([[[create]], [[correct]], [[create, correct]]])("shows only authorized tabs for %j", async (grants) => {
  permissions = grants;
  mount();
  await waitFor(() => expect(screen.getAllByRole("tab")).toHaveLength(permissions.length * 2));
  if (permissions.includes(create)) expect(await screen.findByRole("tab", { name: /Devoluciones creadas 12/ })).toBeVisible();
  else expect(screen.queryByRole("tab", { name: /Devoluciones creadas/ })).toBeNull();
  if (permissions.includes(correct)) expect(await screen.findByRole("tab", { name: /Mis devoluciones 7/ })).toBeVisible();
  else expect(screen.queryByRole("tab", { name: /Mis devoluciones/ })).toBeNull();
  await waitFor(() => expect(api.listReturns).toHaveBeenCalled());
  expect(vi.mocked(api.listReturns).mock.calls.every(([filters]) => filters.limit === 10)).toBe(true);
  if (!permissions.includes(create)) expect(api.listReturnAdvisors).not.toHaveBeenCalled();
});
it.each(["REENVIADA", "ACEPTADA"] as const)("refreshes counters and all lists after reviewing %s", async estado => {
  permissions = [create]; const user = userEvent.setup();
  const row = { id: "d1", tipo_registro: "ADMISION" as const, id_registro: "r1", ciclo: 1, estado, motivo_general: "Unreadable", fecha_creacion: "2026-12-01", fecha_reenvio: null, numero: "123", numero_factura: null, empresa: "EPS", paciente: "Patient", numero_documento: "1", asignado_a: "Advisor", creada_por: "Aux" };
  vi.mocked(api.listReturns).mockResolvedValue({ items: [row], total: 1, limit: 10, offset: 0 });
  vi.mocked(api.getReturn).mockResolvedValue({ ...row, motivo: null, id_anterior: null, resultado_revision: null, documentos: [], eventos: [] });
  vi.mocked(api.acceptReturn).mockResolvedValue({ id: "d1", estado: "ACEPTADA" });
  vi.mocked(api.closeReturn).mockResolvedValue({ id: "d1", estado: "CERRADA" });
  mount();
  await user.click(await screen.findByRole("button", { name: "Consultar admisión 123" }));
  await user.click(await screen.findByRole("button", { name: estado === "REENVIADA" ? "Aceptar corrección" : "Cerrar devolución" }));
  await waitFor(() => expect(api.getReturnCounts).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(api.listReturns).toHaveBeenCalledTimes(4));
});
it("keeps draft and applied filters independently without fetching on tab switches; admin filters by advisor", async () => {
  permissions = [create, correct]; const user = userEvent.setup(); mount();
  await waitFor(() => expect(api.listReturns).toHaveBeenCalledTimes(4));
  await user.type(screen.getByLabelText("Devoluciones creadas: Número"), "123");
  await user.click(screen.getByRole("button", { name: /^Consultar$/ }));
  await waitFor(() => expect(api.listReturns).toHaveBeenCalledWith(expect.objectContaining({ vista: "creadas", numero: "123" }), expect.any(AbortSignal)));
  const calls = vi.mocked(api.listReturns).mock.calls.length;
  await user.click(screen.getByRole("tab", { name: /Mis devoluciones/ }));
  expect(screen.getByLabelText("Mis devoluciones: Número")).toHaveValue("");
  await user.click(screen.getByRole("combobox", { name: "Mis devoluciones: Asesor responsable" }));
  await user.click(await screen.findByRole("option", { name: "Advisor One" }));
  await user.click(screen.getByRole("button", { name: /^Consultar$/ }));
  await waitFor(() => expect(api.listReturns).toHaveBeenCalledWith(expect.objectContaining({ vista: "mias", asesor: "a1" }), expect.any(AbortSignal)));
  await user.click(screen.getByRole("tab", { name: /Devoluciones creadas/ }));
  expect(screen.getByLabelText("Devoluciones creadas: Número")).toHaveValue("123");
  expect(api.listReturns).toHaveBeenCalledTimes(calls + 1);
});
