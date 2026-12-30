// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/shared/toast/toast-provider";
import { ApiError } from "@/lib/http/api-error";
import { PERMISSIONS } from "@/features/auth/permissions";
import { PreauditReviewDialog } from "./preaudit-review-dialog";
import { AuxiliarCreateDialog } from "./auxiliar-create-dialog";
import * as api from "../../api/returns-api";
import type { ReturnDetail } from "../../return-types";
let permissions: string[];
let roles: string[] | undefined;
vi.mock("@/features/auth/use-auth", () => ({ useAuth: () => ({ roles, hasPermission: (p: string) => permissions.includes(p) }) }));
vi.mock("../../api/returns-api", async original => ({ ...await original<typeof api>(), getReturn: vi.fn(), downloadReturnFolderFile: vi.fn(), approve: vi.fn(), cancel: vi.fn(), editReview: vi.fn(), listReturnReasons: vi.fn() }));
const detail = { id: "d1", estado: "PENDIENTE", estado_revision: "PENDIENTE_REVISION", puede_revisar: true, bloqueada_para_creador: false, documentos: [], eventos: [], motivos: [], creada_por: "Auxiliar", fecha_creacion: "2026-01-01", numero: "123" } as unknown as ReturnDetail;
const changed = vi.fn();
beforeEach(() => { roles = undefined; permissions = ["aprobar", "cancelar"].map(p => `facturacion.devoluciones.${p}`); vi.mocked(api.getReturn).mockResolvedValue(detail); });
afterEach(() => { cleanup(); vi.resetAllMocks(); });
function mount() { render(<ToastProvider><PreauditReviewDialog id="d1" onClose={() => {}} onChanged={changed} /></ToastProvider>); }
it("keeps exactly the permitted footer actions in order without No procede", async () => {
  permissions = Object.values(PERMISSIONS);
  mount();
  await screen.findByText("Información del registro");
  const footer = screen.getByRole("dialog").querySelector('[data-slot="dialog-footer"]') as HTMLElement;
  expect(within(footer).getAllByRole("button").map(button => button.textContent)).toEqual(["Editar", "Aprobar devolución", "Cancelar devolución"]);
  expect(screen.queryByRole("button", { name: "No procede" })).toBeNull();
  expect(footer.firstElementChild).toHaveClass("flex", "min-w-0", "flex-wrap", "justify-end", "gap-3");
  for (const button of within(footer).getAllByRole("button")) expect(button).toHaveClass("h-(--control-height)", "px-5", "py-3");
});
it("renders compact sections and the shared fixed shell", async () => {
  mount();
  expect(await screen.findByText("Información del registro")).toBeVisible();
  expect(screen.getAllByRole("heading", { level: 3 }).map(h => h.textContent)).toEqual(["Información del registro", "Información del creador", "Motivos de devolución", "Observaciones del registro"]);
  expect(screen.getByRole("dialog")).toHaveClass("w-[95vw]", "sm:max-w-[min(95vw,1440px)]", "h-auto", "max-h-[calc(100dvh-2rem)]", "overflow-y-auto");
  expect(screen.getByRole("region", { name: "Información del creador" }).querySelectorAll("dt")).toHaveLength(2);
  const footer = screen.getByRole("dialog").querySelector('[data-slot="dialog-footer"]') as HTMLElement;
  expect(within(footer).queryByRole("button", { name: "Cerrar" })).toBeNull();
  expect(screen.getByRole("dialog").querySelector('[data-slot="dialog-header"]')).toHaveClass("shrink-0");
  expect(Array.from(screen.getByRole("region", { name: "Información del registro" }).querySelectorAll("dt")).map(el => el.textContent)).toEqual(["Tipo de registro:", "Número de admisión o transacción:", "Paciente:", "Documento de identificación:", "Empresa / EPS:", "Número de factura:", "Fecha del registro:", "Asesor asignado:", "Estado de origen:"]);
  expect(screen.getByRole("region", { name: "Información del registro" }).querySelector("dl svg, dl [data-slot='card']")).toBeNull();
});
it("uses the same shell for create, with fixed header and footer", async () => {
  vi.mocked(api.listReturnReasons).mockResolvedValue([]);
  render(<ToastProvider><AuxiliarCreateDialog open onOpenChange={() => {}} onCreated={() => {}} /></ToastProvider>);
  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveClass("w-[95vw]", "sm:max-w-[min(95vw,1440px)]", "h-auto", "max-h-[calc(100dvh-2rem)]", "overflow-y-auto");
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
  await screen.findByText("Información del registro");
  for (const text of ["Soportes originales enviados", "Documentos ubicados en la carpeta Devoluciones", "Aún no hay documentos en la carpeta Devoluciones.", "moved.pdf", "missing.pdf"]) expect(screen.queryByText(text)).toBeNull();
  expect(screen.queryByRole("button", { name: "Ver" })).toBeNull();
});
it("suppresses document actions when storage is unavailable", async () => {
  vi.mocked(api.getReturn).mockResolvedValue({ ...detail, almacenamiento_disponible: false });
  mount();
  await screen.findByText("Información del registro");
  expect(screen.queryByText("No fue posible consultar el almacenamiento. Verifica su disponibilidad.")).toBeNull();
  expect(screen.queryByRole("button", { name: "Ver" })).toBeNull();
});
it("hides actions for completed reviews", async () => {
 vi.mocked(api.getReturn).mockResolvedValue({ ...detail, estado_revision: "APROBADA" }); mount();
 await screen.findByText("Información del registro");
 for (const name of ["Editar", "Aprobar devolución", "Cancelar devolución"]) expect(screen.queryByRole("button", { name })).toBeNull();
});
it("hides decision actions without matching permissions", async () => {
  permissions = []; mount();
  await screen.findByText("Información del registro");
  for (const name of ["Editar", "Aprobar devolución", "Cancelar devolución"]) expect(screen.queryByRole("button", { name })).toBeNull();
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
  expect(within(footer).queryByRole("button", { name: "Cerrar" })).toBeNull();
  expect(api.editReview).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Editar" }));
  expect(await screen.findByLabelText("Observación de la devolución")).toHaveValue("Original");
});
it("keeps creator read-only even with decision permissions", async () => {
  vi.mocked(api.getReturn).mockResolvedValue({ ...detail, bloqueada_para_creador: true }); mount();
  expect(await screen.findByText("La devolución quedó bloqueada: la revisión corresponde a otro auxiliar.")).toBeVisible();
  for (const name of ["Editar", "Aprobar devolución", "Cancelar devolución"]) expect(screen.queryByRole("button", { name })).toBeNull();
});
it.each(["approve", "cancel"] as const)("confirms %s and enforces decision notes", async action => {
  const user = userEvent.setup(); const label = { approve: "Aprobar devolución", cancel: "Cancelar devolución" }[action];
  vi.mocked(api[action]).mockResolvedValue({}); mount();
  const button = await screen.findByRole("button", { name: label });
  expect(button).toHaveClass(action === "approve" ? "bg-brand-500" : "bg-red-500");
  await user.click(button);
  expect(api[action]).not.toHaveBeenCalled();
  if (action !== "approve") {
    expect(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Confirmar" })).toBeDisabled();
    await user.type(screen.getByLabelText("Motivo de la operación"), "Justificación");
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
 for (const name of ["Editar","Aprobar devolución","Cancelar devolución"]) expect(screen.getByRole("button",{name})).toBeDisabled();
 expect(api.approve).not.toHaveBeenCalled();
});

it("has only the four ordered cards and responsive layout", async () => {
 mount(); await screen.findByText("Información del registro");
 expect(screen.queryByText("Decisión de preauditoría")).toBeNull();
 expect(screen.queryByLabelText("Observaciones de la decisión")).toBeNull();
 expect(screen.getByText("Consulta y gestión de la devolución")).toBeVisible();
 expect(screen.getByText("Información del creador").closest("section")?.parentElement).toHaveClass("grid", "md:grid-cols-2");
 expect(screen.getByText("Información del registro").closest("section")?.querySelector("dl")).toHaveClass("@2xl:grid-cols-2");
 const footer = screen.getByRole("dialog").querySelector('[data-slot="dialog-footer"]') as HTMLElement;
 for (const name of ["Aprobar devolución", "Cancelar devolución"]) {
 const b=within(footer).getByRole("button",{name}); expect(b).toHaveClass("h-(--control-height)"); expect(b.querySelector("svg")).not.toBeNull();
 }
});

it.each(["ADMISION", "TRANSACCION"] as const)("shows all reasons and source badge for %s", async tipo_registro => {
 vi.mocked(api.getReturn).mockResolvedValue({...detail,tipo_registro,estado_origen:"PENDIENTE",motivos:[{id:"m1",nombre:"Falta soporte"},{id:"m2",nombre:"Datos incorrectos"}]}); mount();
 expect(await screen.findByText(tipo_registro === "ADMISION" ? "Admisión" : "Transacción")).toBeVisible();
 for(const name of ["Falta soporte","Datos incorrectos"]) expect(screen.getByText(name)).toHaveClass("bg-amber-50","text-amber-700");
 expect(screen.getByText("Estado de origen:").nextElementSibling?.querySelector('[data-slot="badge"]')).not.toBeNull();
});
it.each(["editar","aprobar","cancelar"])("shows only the permitted %s action in the footer", async permission => {
 permissions=["facturacion.devoluciones."+permission]; mount(); await screen.findByText("Información del registro");
 const footer=screen.getByRole("dialog").querySelector('[data-slot="dialog-footer"]') as HTMLElement;
 const names={editar:"Editar",aprobar:"Aprobar devolución",cancelar:"Cancelar devolución"};
 expect(within(footer).getAllByRole("button").map(b=>b.textContent)).toEqual([names[permission as keyof typeof names]]);
});
it("locks confirmation while pending and reloads once", async () => {
 let resolve!: (value: {})=>void;
 vi.mocked(api.approve).mockReturnValue(new Promise(r=>{resolve=r;}));
 const user=userEvent.setup(); mount();
 await user.click(await screen.findByRole("button",{name:"Aprobar devolución"}));
 expect(screen.queryByRole("textbox")).toBeNull();
 const popup=screen.getByRole("alertdialog");
 await waitFor(()=>expect(within(popup).getByRole("button",{name:"Cancelar"})).toHaveFocus());
 await user.click(within(popup).getByRole("button",{name:"Confirmar"}));
 expect(within(popup).getByRole("button",{name:"Guardando…"})).toBeDisabled();
 expect(within(popup).getByRole("button",{name:"Cancelar"})).toBeDisabled();
 expect(api.approve).toHaveBeenCalledTimes(1); resolve({});
 await screen.findByText("La devolución fue actualizada correctamente.");
 expect(api.getReturn).toHaveBeenCalledTimes(2);
});

it("hides creator identity for every AUX_ASESORES holder", async () => {
 roles = ["AUX_ASESORES", "OTHER"]; mount();
 await screen.findByText("Información del registro");
 expect(screen.queryByText("Información del creador")).toBeNull();
 expect(screen.queryByText("Usuario que realizó la devolución")).toBeNull();
 expect(screen.getByText("Motivos de devolución").closest("section")?.parentElement).not.toHaveClass("md:grid-cols-2");
});

it("hides the review modal while approval is confirmed and restores it on cancel", async () => {
  const user = userEvent.setup(); mount();
  await user.click(await screen.findByRole("button", { name: "Aprobar devolución" }));
  const popup = await screen.findByRole("alertdialog");
  await waitFor(() => expect(screen.queryByText("Información del registro")).toBeNull());
  expect(popup).toBeVisible();
  await user.click(within(popup).getByRole("button", { name: "Cancelar" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(await screen.findByText("Información del registro")).toBeVisible();
  expect(api.approve).not.toHaveBeenCalled();
});

it("hides the review modal for the cancel decision and restores it on dismiss", async () => {
  const user = userEvent.setup(); mount();
  await user.click(await screen.findByRole("button", { name: "Cancelar devolución" }));
  const popup = await screen.findByRole("alertdialog");
  await waitFor(() => expect(screen.queryByText("Información del registro")).toBeNull());
  await user.click(within(popup).getByRole("button", { name: "Cancelar" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(await screen.findByText("Información del registro")).toBeVisible();
  expect(api.cancel).not.toHaveBeenCalled();
});
it("keeps pending edits when the save confirmation is dismissed", async () => {
  permissions = [...permissions, "facturacion.devoluciones.editar"];
  vi.mocked(api.getReturn).mockResolvedValue({ ...detail, motivos: [{ id: "m1", nombre: "Motivo" }], observacion: "Original" });
  vi.mocked(api.listReturnReasons).mockResolvedValue([{ id: "m1", nombre: "Motivo", codigo: "M1" }]);
  const user = userEvent.setup(); mount();
  await user.click(await screen.findByRole("button", { name: "Editar" }));
  await user.type(await screen.findByLabelText("Observación de la devolución"), " cambio");
  await user.click(screen.getByRole("button", { name: "Guardar cambios" }));
  const popup = await screen.findByRole("alertdialog");
  await waitFor(() => expect(screen.queryByText("Información del registro")).toBeNull());
  await user.click(within(popup).getByRole("button", { name: "Cancelar" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(await screen.findByLabelText("Observación de la devolución")).toHaveValue("Original cambio");
  expect(api.editReview).not.toHaveBeenCalled();
});
