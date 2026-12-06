// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { UserAccessDialog } from "./user-access-dialog";
import * as access from "../api/user-access-api";
import * as users from "../api/users-api";
import { loadRoleOptions } from "../api/role-options";
import { loadPermissionOptions } from "@/features/roles/api/permission-options";
import type { User } from "../types";
const { allowed } = vi.hoisted(() => ({ allowed: { value: true } }));
vi.mock("@/features/auth/use-auth", () => ({ useAuth: () => ({ hasPermission: () => allowed.value }) }));
vi.mock("../api/user-access-api", () => ({ getUser: vi.fn(), getExceptions: vi.fn(), setException: vi.fn(), removeException: vi.fn() }));
vi.mock("../api/users-api", () => ({ assignUserRole: vi.fn(), revokeUserRole: vi.fn() }));
vi.mock("../api/role-options", () => ({ loadRoleOptions: vi.fn() }));
vi.mock("@/features/roles/api/permission-options", () => ({ loadPermissionOptions: vi.fn() }));
const user = { id: "u", nombre_usuario: "ana", primer_nombre: "Ana", primer_apellido: "Sol", roles: [], estado: "activo", correo: "ana@example.org", segundo_nombre: null, segundo_apellido: null, numero_telefono: null } satisfies User;
const done = vi.fn();
beforeEach(() => { vi.resetAllMocks(); allowed.value = true; vi.mocked(access.getUser).mockResolvedValue(user); vi.mocked(access.getExceptions).mockResolvedValue([]); vi.mocked(loadRoleOptions).mockResolvedValue([{ id: "r", codigo: "R", nombre: "Consulta", permisos: ["read"] } as never]); vi.mocked(loadPermissionOptions).mockResolvedValue([{ id: "p", codigo: "read", nombre: "Consultar", modulo: "Usuarios", descripcion: null }]); });
afterEach(cleanup);
const mount = () => render(<UserAccessDialog user={user} onClose={done} onSaved={done} />);
it("updates effective draft live, does not persist switching tabs and saves the exact diff", async () => {
 mount(); await userEvent.click(await screen.findByRole("checkbox", { name: "Consulta" }));
 await userEvent.click(screen.getByRole("tab", { name: "Permisos efectivos" }));
 expect(await screen.findByText("Permitido")).toBeVisible(); expect(screen.getByText("Rol Consulta")).toBeVisible();
 expect(users.assignUserRole).not.toHaveBeenCalled(); expect(access.setException).not.toHaveBeenCalled();
 await userEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
 await waitFor(() => expect(done).toHaveBeenCalledOnce());
 expect(users.assignUserRole).toHaveBeenCalledExactlyOnceWith("u", "r"); expect(users.revokeUserRole).not.toHaveBeenCalled();
});
it("asks to discard changes on Escape without persisting", async () => {
 mount(); await userEvent.click(await screen.findByRole("checkbox", { name: "Consulta" })); await userEvent.keyboard("{Escape}");
 expect(await screen.findByRole("alertdialog")).toHaveTextContent("Descartar cambios");
 expect(done).not.toHaveBeenCalled(); await userEvent.click(screen.getByRole("button", { name: "Descartar cambios" })); expect(done).toHaveBeenCalledOnce(); expect(users.assignUserRole).not.toHaveBeenCalled();
});
it("keeps read-only sections available without mutation permissions", async () => {
 allowed.value = false; mount(); expect(await screen.findByText(/Solo lectura: necesitas identity.users.assign_roles/)).toBeVisible();
 await userEvent.click(screen.getByRole("tab", { name: "Excepciones" })); expect(await screen.findByText(/Solo lectura: necesitas identity.users.assign_permissions/)).toBeVisible(); expect(screen.getByRole("button", { name: "Guardar cambios" })).toBeDisabled(); expect(loadRoleOptions).not.toHaveBeenCalled(); expect(loadPermissionOptions).not.toHaveBeenCalled();
});
it("retries independent role errors without hiding exceptions", async () => {
 vi.mocked(loadRoleOptions).mockRejectedValueOnce(new Error("offline")).mockResolvedValue([]);
 mount(); await userEvent.click(await screen.findByRole("button", { name: "Reintentar roles" }));
 await waitFor(() => expect(loadRoleOptions).toHaveBeenCalledTimes(2)); await userEvent.click(screen.getByRole("tab", { name: "Excepciones" })); expect(await screen.findByText("Sin excepciones individuales.")).toBeVisible();
});

it("keeps checkpoints after partial save and sends only exception differences", async () => {
 vi.mocked(access.getExceptions).mockResolvedValue([{ permiso: "read", tipo: "otorgado" }]);
 vi.mocked(access.setException).mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ permiso: "read", tipo: "revocado" });
 mount(); await userEvent.click(await screen.findByRole("checkbox", { name: "Consulta" }));
 await userEvent.click(screen.getByRole("tab", { name: "Excepciones" }));
 await userEvent.click(screen.getByRole("button", { name: "Revocar Consultar" }));
 await userEvent.click(screen.getByRole("button", { name: "Confirmar" }));
 expect(access.setException).not.toHaveBeenCalled();
 await userEvent.click(screen.getByRole("tab", { name: "Permisos efectivos" }));
 expect(await screen.findByText("Denegado")).toBeVisible();
 await userEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
 expect(await screen.findByRole("alert")).toHaveTextContent("Cambios ya aplicados: asignar Consulta");
 expect(done).not.toHaveBeenCalled();
 await userEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
 await waitFor(() => expect(done).toHaveBeenCalledOnce());
 expect(users.assignUserRole).toHaveBeenCalledExactlyOnceWith("u", "r");
 expect(access.setException).toHaveBeenCalledTimes(2);
 expect(access.setException).toHaveBeenLastCalledWith("u", "p", "revocado");
 expect(access.removeException).not.toHaveBeenCalled();
});
it("removes an exception only when saved", async () => {
 vi.mocked(access.getExceptions).mockResolvedValue([{ permiso: "read", tipo: "revocado" }]);
 mount(); await screen.findByRole("checkbox", { name: "Consulta" });
 await userEvent.click(screen.getByRole("tab", { name: "Excepciones" }));
 await userEvent.click(screen.getByRole("button", { name: "Quitar excepción Consultar" }));
 await userEvent.click(screen.getByRole("button", { name: "Confirmar" }));
 expect(access.removeException).not.toHaveBeenCalled();
 await userEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
 await waitFor(() => expect(done).toHaveBeenCalledOnce());
 expect(access.removeException).toHaveBeenCalledExactlyOnceWith("u", "p");
 expect(users.assignUserRole).not.toHaveBeenCalled(); expect(access.setException).not.toHaveBeenCalled();
});
it("shows independent exception errors and loading states, allowing retry", async () => {
 vi.mocked(access.getExceptions).mockRejectedValueOnce(new Error("offline")).mockResolvedValue([]);
 mount(); await screen.findByRole("checkbox", { name: "Consulta" });
 await userEvent.click(screen.getByRole("tab", { name: "Excepciones" }));
 await userEvent.click(await screen.findByRole("button", { name: "Reintentar excepciones" }));
 await waitFor(() => expect(access.getExceptions).toHaveBeenCalledTimes(2));
 expect(screen.getByText("Sin excepciones individuales.")).toBeVisible();
});
