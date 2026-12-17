// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { render, screen, cleanup, waitFor, within } from "@testing-library/react";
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
beforeEach(() => { vi.resetAllMocks(); allowed.value = true; vi.mocked(access.getUser).mockResolvedValue(user); vi.mocked(access.getExceptions).mockResolvedValue([]); vi.mocked(loadRoleOptions).mockResolvedValue([{ id: "r", codigo: "R", nombre: "Consulta", estado: "activo", permisos: ["read"] } as never]); vi.mocked(loadPermissionOptions).mockResolvedValue([{ id: "p", codigo: "read", nombre: "Consultar", modulo: "Usuarios", descripcion: null }]); });
afterEach(cleanup);
const mount = () => render(<UserAccessDialog user={user} onClose={done} onSaved={done} />);
it("updates effective draft live, does not persist switching tabs and saves the exact diff", async () => {
 mount(); await userEvent.click(await screen.findByRole("checkbox", { name: "Consulta" }));
 await userEvent.click(screen.getByRole("tab", { name: "Permisos efectivos" }));
 expect(within(screen.getByRole("tabpanel")).getByText("Permitido")).toBeVisible(); expect(within(screen.getByRole("tabpanel")).getByText("Rol: Consulta")).toBeVisible();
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
 await waitFor(() => expect(loadRoleOptions).toHaveBeenCalledTimes(2)); await userEvent.click(screen.getByRole("tab", { name: "Excepciones" })); expect(await screen.findByText("Este usuario no tiene modificaciones individuales.")).toBeVisible();
});

it("keeps checkpoints after partial save and sends only exception differences", async () => {
 vi.mocked(access.getExceptions).mockResolvedValue([{ permiso: "read", tipo: "otorgado" }]);
 vi.mocked(access.setException).mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ permiso: "read", tipo: "revocado" });
 mount(); await userEvent.click(await screen.findByRole("checkbox", { name: "Consulta" }));
 await userEvent.click(screen.getByRole("tab", { name: "Excepciones" }));
 await userEvent.click(screen.getAllByRole("button", { name: "Quitar excepción Consultar" })[0]);
 await userEvent.click(screen.getByRole("button", { name: "Confirmar" }));
 await userEvent.click(screen.getByRole("button", { name: "Revocar mediante excepción Consultar" }));
 await userEvent.click(screen.getByRole("button", { name: "Confirmar" }));
 expect(access.setException).not.toHaveBeenCalled();
 await userEvent.click(screen.getByRole("tab", { name: "Permisos efectivos" }));
 expect(within(screen.getByRole("tabpanel")).getByText("Denegado")).toBeVisible();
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
 await userEvent.click(screen.getAllByRole("button", { name: "Quitar excepción Consultar" })[0]);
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
 expect(screen.getByText("Este usuario no tiene modificaciones individuales.")).toBeVisible();
});

it("renders loaded header and preserves role search, counter and pending selection across tabs", async () => {
 vi.mocked(access.getUser).mockResolvedValue({ ...user, nombre_usuario: "loaded", roles: ["R"] });
 mount(); const checkbox = await screen.findByRole("checkbox", { name: "Consulta" });
 expect(screen.getByText("loaded")).toBeVisible(); expect(screen.getByText("Ana Sol")).toBeVisible();
 expect(screen.getByText("ana@example.org")).toBeVisible(); expect(screen.getByText("Activo")).toBeVisible();
 expect(screen.getByText("1 roles seleccionados")).toBeVisible();
 expect(screen.getByText("Roles asignados (1)")).toBeVisible();
 expect(screen.getByText("Nombre completo")).toBeVisible();
 expect(screen.queryByText("AS")).not.toBeInTheDocument(); // no initials avatar
 expect(screen.getByRole("dialog").querySelector("svg.lucide-shield-check")).toBeNull(); // no role icons
 await userEvent.click(checkbox);
 await userEvent.type(screen.getByRole("searchbox", { name: "Buscar roles" }), "missing");
 expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
 await userEvent.click(screen.getByRole("tab", { name: "Excepciones" }));
 await userEvent.click(screen.getByRole("tab", { name: "Roles" }));
 expect(screen.getByRole("searchbox", { name: "Buscar roles" })).toHaveValue("missing");
 expect(screen.getByText("0 roles seleccionados")).toBeVisible();
 expect(screen.getByRole("button", { name: "Guardar cambios" })).toBeEnabled();
 expect(users.revokeUserRole).not.toHaveBeenCalled();
});
it("shows inherited, granted and revoked rows, real module counts and independent filters", async () => {
 vi.mocked(access.getUser).mockResolvedValue({ ...user, roles: ["R"] });
 vi.mocked(loadPermissionOptions).mockResolvedValue([
 { id: "p", codigo: "read", nombre: "Consultar", modulo: "Usuarios", descripcion: null },
 { id: "w", codigo: "write", nombre: "Editar", modulo: "Usuarios", descripcion: null },
 { id: "x", codigo: "extra", nombre: "Extra", modulo: "Otros", descripcion: null },
 ]);
 vi.mocked(access.getExceptions).mockResolvedValue([{ permiso: "write", tipo: "revocado" }, { permiso: "extra", tipo: "otorgado" }]);
 mount(); await screen.findByRole("checkbox", { name: "Consulta" });
 await userEvent.click(screen.getByRole("tab", { name: "Permisos efectivos" }));
 const panel = () => within(screen.getByRole("tabpanel"));
 expect(panel().getByText("Rol: Consulta")).toBeVisible();
 expect(panel().getByText("Excepción: otorgado")).toBeVisible();
 expect(panel().getByText("Excepción: revocado")).toBeVisible();
 expect(panel().getByRole("button", { name: "Usuarios (2 / 2)" })).toBeVisible();
 await userEvent.type(panel().getByRole("searchbox"), "write");
 expect(panel().getByRole("button", { name: "Usuarios (1 / 2)" })).toBeVisible();
 expect(panel().queryByText("Consultar")).not.toBeInTheDocument();
 await userEvent.clear(panel().getByRole("searchbox"));
 await userEvent.click(panel().getByRole("combobox", { name: "Módulo" }));
 await userEvent.click(screen.getByRole("option", { name: "Otros" }));
 expect(panel().queryByText("Consultar")).not.toBeInTheDocument();
 expect(panel().getByText("Extra")).toBeVisible();
 await waitFor(() => expect(screen.queryByRole("option", { name: "Otros" })).not.toBeInTheDocument());
 panel().getByRole("combobox", { name: "Estado efectivo" }).focus();
 await userEvent.keyboard("{ArrowDown}");
 await userEvent.click(await screen.findByRole("option", { name: "Denegado" }));
 expect(panel().getByText("No hay permisos que coincidan con los filtros.")).toBeVisible();
});
it("offers one contextual catalog action and removing an exception restores inheritance immediately", async () => {
 vi.mocked(access.getUser).mockResolvedValue({ ...user, roles: ["R"] });
 vi.mocked(access.getExceptions).mockResolvedValue([{ permiso: "read", tipo: "revocado" }]);
 mount(); await screen.findByRole("checkbox", { name: "Consulta" });
 await userEvent.click(screen.getByRole("tab", { name: "Excepciones" }));
 const panel = within(screen.getByRole("tabpanel"));
 expect(panel.getByText("Excepciones configuradas")).toBeVisible();
 expect(panel.getByText("Catálogo de permisos")).toBeVisible();
 const catalog = within(panel.getByText("Catálogo de permisos").closest('[data-slot="card"]') as HTMLElement);
 expect(catalog.getAllByRole("button").filter(b => b.textContent === "Quitar excepción")).toHaveLength(1);
 expect(catalog.queryByRole("button", { name: /Otorgar|Revocar/ })).not.toBeInTheDocument();
 await userEvent.click(catalog.getByRole("button", { name: "Quitar excepción Consultar" }));
 await userEvent.click(screen.getByRole("button", { name: "Confirmar" }));
 expect(panel.getByText("Este usuario no tiene modificaciones individuales.")).toBeVisible();
 expect(catalog.getByText("Permitido")).toBeVisible(); expect(catalog.getByText("Rol: Consulta")).toBeVisible();
 expect(catalog.getByRole("button", { name: "Revocar mediante excepción Consultar" })).toBeVisible();
 expect(access.removeException).not.toHaveBeenCalled();
});
it("offers only grant for a denied permission without an exception", async () => {
 mount(); await screen.findByRole("checkbox", { name: "Consulta" });
 await userEvent.click(screen.getByRole("tab", { name: "Excepciones" }));
 expect(screen.getByRole("button", { name: "Otorgar mediante excepción Consultar" })).toBeVisible();
 expect(screen.queryByRole("button", { name: /Revocar mediante|Quitar excepción/ })).not.toBeInTheDocument();
});
