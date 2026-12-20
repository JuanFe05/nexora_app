// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/shared/toast/toast-provider";
import { ApiError } from "@/lib/http/api-error";
import { PreauditReviewDialog } from "./preaudit-review-dialog";
import { AuxiliarCreateDialog } from "./auxiliar-create-dialog";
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
it("renders compact sections and the shared fixed shell", async () => {
  mount();
  expect(await screen.findByText("Decisión de preauditoría")).toBeVisible();
  expect(screen.getAllByRole("heading", { level: 3 }).map(h => h.textContent)).toEqual(["Información del registro", "Motivos de devolución", "Observaciones del registro", "Información del creador", "Decisión de preauditoría"]);
  expect(screen.getByRole("dialog")).toHaveClass("sm:max-w-[1200px]", "overflow-hidden");
  const footer = screen.getByRole("dialog").querySelector('[data-slot="dialog-footer"]') as HTMLElement;
  expect(within(footer).getByRole("button", { name: "Cerrar" })).toBeVisible();
  expect(screen.getByRole("dialog").querySelector('[data-slot="dialog-header"]')).toHaveClass("shrink-0");
  expect(Array.from(screen.getByRole("dialog").querySelectorAll("dt")).map(el => el.textContent)).toEqual(["Tipo de registro", "Número de admisión o transacción", "Paciente", "Documento de identificación", "Empresa / EPS", "Número de factura", "Fecha del registro", "Usuario que realizó la devolución", "Asesor asignado", "Estado de origen"]);
});
it("uses the same shell for create, with fixed header and footer", async () => {
  vi.mocked(api.listReturnReasons).mockResolvedValue([]);
  render(<ToastProvider><AuxiliarCreateDialog open onOpenChange={() => {}} onCreated={() => {}} /></ToastProvider>);
  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveClass("sm:max-w-[1200px]", "overflow-hidden", "max-h-[90dvh]");
  expect(dialog.querySelector('[data-slot="dialog-header"]')).toHaveClass("shrink-0");
  expect(dialog.querySelector('[data-slot="dialog-footer"]')).toHaveClass("shrink-0");
  expect(await screen.findByRole("button", { name: "Crear devolución" })).toBeDisabled();
});
it("removes original and folder document presentation even with available files", async () => {
  vi.mocked(api.getReturn).mockResolvedValue({ ...detail, almacenamiento_disponible: true,
    soportes_originales: [
      { id: "s1", nombre_archivo: "moved.pdf", disponible: true, ubicacion_actual: "EPS/Admisiones/123/Devoluciones/moved.pdf" },
      { id: "s2", nombre_archivo: "missing.pdf", disponible: false, ubicacion_actual: null },
    ] as ReturnDetail["soportes_originales"],
    documentos_devoluciones: [{ nombre: "moved.pdf", tamano_bytes: 10, ruta_relativa: "EPS/Admisiones/123/Devoluciones/moved.pdf" }],
  });
  mount();
  await screen.findByText("Decisión de preauditoría");
  for (const text of ["Soportes originales enviados", "Documentos ubicados en la carpeta Devoluciones", "Aún no hay documentos en la carpeta Devoluciones.", "moved.pdf", "missing.pdf"]) expect(screen.queryByText(text)).toBeNull();
  expect(screen.queryByRole("button", { name: "Ver" })).toBeNull();
});
it("suppresses document actions when storage is unavailable", async () => {
  vi.mocked(api.getReturn).mockResolvedValue({ ...detail, almacenamiento_disponible: false });
  mount();
  await screen.findByText("Decisión de preauditoría");
  expect(screen.queryByText("No fue posible consultar el almacenamiento. Verifica su disponibilidad.")).toBeNull();
  expect(screen.queryByRole("button", { name: "Ver" })).toBeNull();
});
it("keeps decided notes read-only and hides decision actions", async () => {
  vi.mocked(api.getReturn).mockResolvedValue({ ...detail, estado_revision: "APROBADA", observacion_decision: "Decisión guardada", fecha_decision: "2026-01-02T12:00:00Z" });
  mount();
  expect(await screen.findByLabelText("Observaciones de la decisión")).toHaveValue("Decisión guardada");
  expect(screen.getByLabelText("Observaciones de la decisión")).toHaveAttribute("readonly");
  for (const name of ["Editar", "Aprobar devolución", "No procede", "Cancelar"]) expect(screen.queryByRole("button", { name })).toBeNull();
});
it("hides decision actions without matching permissions", async () => {
  permissions = []; mount();
  await screen.findByText("Decisión de preauditoría");
  for (const name of ["Editar", "Aprobar devolución", "No procede", "Cancelar"]) expect(screen.queryByRole("button", { name })).toBeNull();
});
it("edits observation through confirmed review endpoint", async () => {
  permissions = ["facturacion.devoluciones.editar"];
  vi.mocked(api.getReturn).mockResolvedValue({ ...detail, motivos: [{ id: "m1", nombre: "Motivo" }], observacion: "Anterior" });
  vi.mocked(api.listReturnReasons).mockResolvedValue([{ id: "m1", nombre: "Motivo", codigo: "M1" }]);
  vi.mocked(api.editReview).mockResolvedValue({});
  const user = userEvent.setup(); mount();
  await user.click(await screen.findByRole("button", { name: "Editar" }));
  expect(await screen.findByRole("button", { name: "Cancelar edición" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Guardar cambios" })).toBeDisabled();
  await user.clear(await screen.findByLabelText("Observación de la devolución"));
  await user.type(screen.getByLabelText("Observación de la devolución"), "Nueva");
  await user.click(screen.getByRole("button", { name: "Guardar cambios" }));
  expect(api.editReview).not.toHaveBeenCalled();
  await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Confirmar" }));
  expect(api.editReview).toHaveBeenCalledWith("d1", { motivos: ["m1"], observacion: "Nueva" });
});
it("discards edits without saving and restores the consult footer", async () => {
  permissions = ["facturacion.devoluciones.editar"];
  vi.mocked(api.getReturn).mockResolvedValue({ ...detail, motivos: [{ id: "m1", nombre: "Motivo" }], observacion: "Original" });
  vi.mocked(api.listReturnReasons).mockResolvedValue([{ id: "m1", nombre: "Motivo", codigo: "M1" }]);
  const user = userEvent.setup(); mount();
  await user.click(await screen.findByRole("button", { name: "Editar" }));
  await user.type(await screen.findByLabelText("Observación de la devolución"), " cambio");
  await user.click(screen.getByRole("button", { name: "Cancelar edición" }));
  expect(screen.getByText("Original")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Guardar cambios" })).toBeNull();
  const footer = screen.getByRole("dialog").querySelector('[data-slot="dialog-footer"]') as HTMLElement;
  expect(within(footer).getByRole("button", { name: "Cerrar" })).toBeVisible();
  expect(api.editReview).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Editar" }));
  expect(await screen.findByLabelText("Observación de la devolución")).toHaveValue("Original");
});
it("keeps creator read-only even with decision permissions", async () => {
  vi.mocked(api.getReturn).mockResolvedValue({ ...detail, bloqueada_para_creador: true }); mount();
  expect(await screen.findByText("La devolución quedó bloqueada: la revisión corresponde a otro auxiliar.")).toBeVisible();
  for (const name of ["Editar", "Aprobar devolución", "No procede", "Cancelar"]) expect(screen.queryByRole("button", { name })).toBeNull();
});
it.each(["approve", "rejectNoProcede", "cancel"] as const)("confirms %s and enforces decision notes", async action => {
  const user = userEvent.setup(); const label = { approve: "Aprobar devolución", rejectNoProcede: "No procede", cancel: "Cancelar" }[action];
  vi.mocked(api[action]).mockResolvedValue({}); mount();
  const button = await screen.findByRole("button", { name: label });
  expect(button).toHaveClass(action === "approve" ? "bg-brand-500" : action === "cancel" ? "border-gray-300" : "text-error-600");
  await user.click(button);
  expect(api[action]).not.toHaveBeenCalled();
  if (action !== "approve") {
    expect(screen.getByText("Las observaciones son obligatorias.")).toBeVisible();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await user.type(screen.getByLabelText("Observaciones de la decisión"), "Justificación");
    await user.click(screen.getByRole("button", { name: label }));
  }
  const confirmButton = within(screen.getByRole("alertdialog")).getByRole("button", { name: "Confirmar" });
  if (action !== "approve") expect(confirmButton).toHaveClass("bg-red-500");
  await user.click(confirmButton);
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

it("uses es_propia to prevent decisions even when API review permission is true", async () => {
 permissions.push("facturacion.devoluciones.editar");
 vi.mocked(api.getReturn).mockResolvedValue({...detail, es_propia:true, puede_revisar:true}); mount();
 expect(await screen.findByText("No puedes gestionar una devolución que creaste")).toBeVisible();
 for (const name of ["Editar","Aprobar devolución","No procede","Cancelar"]) expect(screen.getByRole("button",{name})).toBeDisabled();
 expect(api.approve).not.toHaveBeenCalled();
});
