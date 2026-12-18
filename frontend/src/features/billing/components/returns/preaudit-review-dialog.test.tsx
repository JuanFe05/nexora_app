// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/shared/toast/toast-provider";
import { ApiError } from "@/lib/http/api-error";
import { PreauditReviewDialog } from "./preaudit-review-dialog";
import * as api from "../../api/returns-api";
import type { ReturnDetail } from "../../return-types";
let permissions: string[];
vi.mock("@/features/auth/use-auth", () => ({ useAuth: () => ({ hasPermission: (p: string) => permissions.includes(p) }) }));
vi.mock("../../api/returns-api", async original => ({ ...await original<typeof api>(), getReturn: vi.fn(), downloadReturnFolderFile: vi.fn(), approve: vi.fn(), rejectNoProcede: vi.fn(), cancel: vi.fn(), editReview: vi.fn(), listReturnReasons: vi.fn() }));
const detail = { id: "d1", estado: "PENDIENTE", estado_revision: "PENDIENTE_REVISION", puede_revisar: true, bloqueada_para_creador: false, documentos: [], eventos: [], motivos: [], creada_por: "Auxiliar", fecha_creacion: "2026-01-01", numero: "123" } as unknown as ReturnDetail;
const changed = vi.fn();
beforeEach(() => { permissions = ["aprobar", "rechazar", "cancelar"].map(p => `facturacion.devoluciones.${p}`); vi.mocked(api.getReturn).mockResolvedValue(detail); });
afterEach(() => { cleanup(); vi.resetAllMocks(); });
function mount() { render(<ToastProvider><PreauditReviewDialog id="d1" onClose={() => {}} onChanged={changed} /></ToastProvider>); }
it("renders all seven sections and safe folder empty state", async () => {
  mount();
  expect(await screen.findByText("7 Decisión de preauditoría")).toBeVisible();
  expect(screen.getAllByRole("heading", { level: 3 }).filter(h => /^[1-7] /.test(h.textContent ?? ""))).toHaveLength(7);
  expect(screen.getByText("Aún no hay documentos en la carpeta Devoluciones.")).toBeVisible();
  expect(screen.queryByRole("link")).toBeNull();
});
it("shows only available original and folder document actions", async () => {
  vi.mocked(api.getReturn).mockResolvedValue({ ...detail, almacenamiento_disponible: true,
    soportes_originales: [
      { id: "s1", nombre_archivo: "moved.pdf", disponible: true, ubicacion_actual: "EPS/Admisiones/123/Devoluciones/moved.pdf" },
      { id: "s2", nombre_archivo: "missing.pdf", disponible: false, ubicacion_actual: null },
    ] as ReturnDetail["soportes_originales"],
    documentos_devoluciones: [{ nombre: "moved.pdf", tamano_bytes: 10, ruta_relativa: "EPS/Admisiones/123/Devoluciones/moved.pdf" }],
  });
  vi.mocked(api.downloadReturnFolderFile).mockResolvedValue(new Blob());
  URL.createObjectURL = vi.fn(() => "blob:pdf");
  URL.revokeObjectURL = vi.fn();
  const open = vi.spyOn(window, "open").mockImplementation(() => null);
  mount();
  expect(await screen.findByText("Movido a Devoluciones/moved.pdf")).toBeVisible();
  expect(screen.getByText("No disponible en el almacenamiento")).toBeVisible();
  const buttons = screen.getAllByRole("button", { name: "Ver" });
  expect(buttons).toHaveLength(2);
  await userEvent.click(buttons[0]);
  expect(api.downloadReturnFolderFile).toHaveBeenCalledWith("d1", "moved.pdf");
  expect(open).toHaveBeenCalled();
  open.mockRestore();
});
it("suppresses document actions when storage is unavailable", async () => {
  vi.mocked(api.getReturn).mockResolvedValue({ ...detail, almacenamiento_disponible: false });
  mount();
  expect(await screen.findByText("No fue posible consultar el almacenamiento. Verifica su disponibilidad.")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Ver" })).toBeNull();
});
it("hides decision actions without matching permissions", async () => {
  permissions = []; mount();
  await screen.findByText("7 Decisión de preauditoría");
  for (const name of ["Editar", "Aprobar devolución", "No procede", "Cancelar"]) expect(screen.queryByRole("button", { name })).toBeNull();
});
it("edits observation through confirmed review endpoint", async () => {
  permissions = ["facturacion.devoluciones.editar"];
  vi.mocked(api.getReturn).mockResolvedValue({ ...detail, motivos: [{ id: "m1", nombre: "Motivo" }], observacion: "Anterior" });
  vi.mocked(api.listReturnReasons).mockResolvedValue([{ id: "m1", nombre: "Motivo", codigo: "M1" }]);
  vi.mocked(api.editReview).mockResolvedValue({});
  const user = userEvent.setup(); mount();
  await user.click(await screen.findByRole("button", { name: "Editar" }));
  await user.clear(await screen.findByLabelText("Observación de la devolución"));
  await user.type(screen.getByLabelText("Observación de la devolución"), "Nueva");
  await user.click(screen.getByRole("button", { name: "Guardar cambios" }));
  expect(api.editReview).not.toHaveBeenCalled();
  await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Confirmar" }));
  expect(api.editReview).toHaveBeenCalledWith("d1", { motivos: ["m1"], observacion: "Nueva" });
});
it("keeps creator read-only even with decision permissions", async () => {
  vi.mocked(api.getReturn).mockResolvedValue({ ...detail, bloqueada_para_creador: true }); mount();
  expect(await screen.findByText("La devolución quedó bloqueada: la revisión corresponde a otro auxiliar.")).toBeVisible();
  for (const name of ["Editar", "Aprobar devolución", "No procede", "Cancelar"]) expect(screen.queryByRole("button", { name })).toBeNull();
});
it.each(["approve", "rejectNoProcede", "cancel"] as const)("confirms %s and enforces decision notes", async action => {
  const user = userEvent.setup(); const label = { approve: "Aprobar devolución", rejectNoProcede: "No procede", cancel: "Cancelar" }[action];
  vi.mocked(api[action]).mockResolvedValue({}); mount();
  await user.click(await screen.findByRole("button", { name: label }));
  expect(api[action]).not.toHaveBeenCalled();
  if (action !== "approve") {
    expect(screen.getByText("Las observaciones son obligatorias.")).toBeVisible();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await user.type(screen.getByLabelText("Observaciones de la decisión"), "Justificación");
    await user.click(screen.getByRole("button", { name: label }));
  }
  await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Confirmar" }));
  expect(api[action]).toHaveBeenCalledWith("d1", ...(action === "approve" ? [] : [{ observacion: "Justificación" }]));
  expect(await screen.findByText("La devolución fue actualizada correctamente.")).toBeVisible();
  expect(changed).toHaveBeenCalledTimes(1);
});
it.each([403, 409])("retains API %s error inside detail without refreshing", async status => {
  const user = userEvent.setup(); vi.mocked(api.approve).mockRejectedValue(new ApiError(status, "La decisión no está permitida.", null)); mount();
  await user.click(await screen.findByRole("button", { name: "Aprobar devolución" }));
  await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Confirmar" }));
  expect(await within(screen.getByRole("dialog")).findByText("La decisión no está permitida.")).toBeVisible();
  expect(changed).not.toHaveBeenCalled();
});
