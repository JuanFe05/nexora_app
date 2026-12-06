// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/shared/toast/toast-provider";
import * as api from "../api/user-access-api";
import * as users from "../api/users-api";
import UserDetailPage from "./user-detail-page";
import { useAuth } from "@/features/auth/use-auth";
import { PERMISSIONS } from "@/features/auth/permissions";
vi.mock("../api/user-access-api", { spy: true });
vi.mock("../api/users-api", { spy: true });
vi.mock("../api/role-options", () => ({ loadRoleOptions: async () => [{ id: "r", codigo: "VENTAS", nombre: "Ventas" }] }));
vi.mock("@/features/roles/api/permission-options", () => ({ loadPermissionOptions: async () => [{ id: "p", codigo: "identity.users.view", nombre: "Ver usuarios", modulo: "identity", descripcion: null }] }));
vi.mock("@/features/auth/use-auth", () => ({ useAuth: vi.fn() }));
afterEach(cleanup);
beforeEach(() => {
 vi.clearAllMocks();
 vi.mocked(useAuth).mockReturnValue({ hasPermission: () => true } as unknown as ReturnType<typeof useAuth>);
 vi.mocked(api.removeException).mockResolvedValue(undefined);
 vi.mocked(api.getUser).mockResolvedValue({ id: "u", nombre_usuario: "ana", roles: ["VENTAS"] } as Awaited<ReturnType<typeof api.getUser>>);
 vi.mocked(api.getExceptions).mockResolvedValue([]);
 vi.mocked(api.getEffectivePermissions).mockResolvedValue({ roles: ["VENTAS"], permisos: [] });
 vi.mocked(api.setException).mockResolvedValue({ permiso: "identity.users.view", tipo: "otorgado" });
 vi.mocked(users.revokeUserRole).mockResolvedValue(undefined);
});
function mount() { render(<ToastProvider><MemoryRouter initialEntries={["/usuarios/u"]}><Routes><Route path="/usuarios/:id" element={<UserDetailPage />} /></Routes></MemoryRouter></ToastProvider>); }
it("shows three sections, confirms grants and revocations exactly, cancels without writes and refreshes effective permissions", async () => {
 mount();
 expect(await screen.findByRole("heading", { name: "Permisos efectivos" })).toBeVisible();
 expect(screen.getByRole("heading", { name: "Excepciones individuales" })).toBeVisible();
 await userEvent.click(screen.getByRole("button", { name: "Otorgar Ver usuarios" }));
 expect(screen.getByText("Esto afecta solo a este usuario, no a su rol Ventas")).toBeVisible();
 await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
 expect(api.setException).not.toHaveBeenCalled();
 vi.mocked(api.getExceptions).mockResolvedValue([{ permiso: "identity.users.view", tipo: "otorgado" }]);
 vi.mocked(api.getEffectivePermissions).mockResolvedValue({ roles: ["VENTAS"], permisos: ["identity.users.view"] });
 await userEvent.click(screen.getByRole("button", { name: "Otorgar Ver usuarios" }));
 await userEvent.click(screen.getByRole("button", { name: "Confirmar" }));
 await waitFor(() => expect(api.setException).toHaveBeenCalledWith("u", "p", "otorgado"));
 expect(await screen.findByText("Excepción sobre el rol: Otorgado")).toBeVisible();
 await userEvent.click(screen.getByRole("switch", { name: "Otorgar o revocar Ver usuarios" }));
 expect(screen.getByText("Esto afecta solo a este usuario, no a su rol Ventas")).toBeVisible();
 await userEvent.click(screen.getByRole("button", { name: "Confirmar" }));
 await waitFor(() => expect(api.setException).toHaveBeenLastCalledWith("u", "p", "revocado"));
 expect(api.getEffectivePermissions).toHaveBeenCalledTimes(3);
});
it("refetches after a role change without reload", async () => {
 mount();
 await userEvent.click(await screen.findByRole("checkbox", { name: "Ventas" }));
 await waitFor(() => expect(users.revokeUserRole).toHaveBeenCalledWith("u", "r"));
 await waitFor(() => expect(api.getEffectivePermissions).toHaveBeenCalledTimes(2));
});
it("shows Spanish loading and retryable errors", async () => {
 vi.mocked(api.getUser).mockRejectedValue(new Error("Fallo"));
 mount();
 expect(screen.getByRole("status")).toHaveTextContent("Cargando usuario");
 expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo cargar el usuario");
 expect(screen.getByRole("button", { name: "Reintentar" })).toBeVisible();
});

it.each(["exceptions", "effective"] as const)("isolates %s failure and retries inside its card", async resource => {
 const method = resource === "exceptions" ? api.getExceptions : api.getEffectivePermissions;
 vi.mocked(method).mockRejectedValueOnce(new Error("Fallo"));
 mount();
 expect(await screen.findByRole("heading", { name: "Rol(es) asignado(s)" })).toBeVisible();
 const card = screen.getByRole("region", { name: resource === "exceptions" ? "Excepciones individuales" : "Permisos efectivos" });
 expect(await within(card).findByRole("alert")).toBeVisible();
 await userEvent.click(within(card).getByRole("button", { name: /Reintentar/ }));
 await waitFor(() => expect(within(card).queryByRole("alert")).not.toBeInTheDocument());
 expect(api.setException).not.toHaveBeenCalled();
 expect(users.revokeUserRole).not.toHaveBeenCalled();
});

it.each([true, false])("shows current exceptions read-only with catalog access %s", async canViewCatalog => {
 vi.mocked(useAuth).mockReturnValue({ hasPermission: (code: string) => code !== PERMISSIONS.usersAssignPermissions && (canViewCatalog || code !== PERMISSIONS.permissionsView) } as ReturnType<typeof useAuth>);
 vi.mocked(api.getExceptions).mockResolvedValue([
  { permiso: "identity.users.view", tipo: "otorgado" },
  { permiso: "identity.users.update", tipo: "revocado" },
 ]);
 mount();
 const card = await screen.findByRole("region", { name: "Excepciones individuales" });
 expect(within(card).getByText("Solo lectura: necesitas identity.users.assign_permissions para editar excepciones individuales.")).toHaveAttribute("role", "status");
 const list = within(card).getByRole("list", { name: "Excepciones vigentes" });
 expect(within(list).getByText("Excepción sobre el rol: Otorgado")).toBeVisible();
 expect(within(list).getByText("Excepción sobre el rol: Revocado")).toBeVisible();
 expect(list.compareDocumentPosition(within(card).getByRole("heading", { name: "Agregar excepción" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 for (const button of within(card).queryAllByRole("button", { name: /Otorgar|Revocar|Quitar/ })) {
  expect(button).toBeDisabled();
  await userEvent.click(button);
 }
 for (const toggle of within(card).queryAllByRole("switch")) {
  expect(toggle).toHaveAttribute("aria-disabled", "true");
  await userEvent.click(toggle);
 }
 expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
 expect(api.setException).not.toHaveBeenCalled();
 expect(api.removeException).not.toHaveBeenCalled();
 expect(api.getEffectivePermissions).toHaveBeenCalledTimes(1);
});

it("removes an exception and displays refetched effective permissions without reload", async () => {
 vi.mocked(api.getExceptions).mockResolvedValueOnce([{ permiso: "identity.users.view", tipo: "revocado" }]).mockResolvedValue([]);
 vi.mocked(api.getEffectivePermissions).mockResolvedValueOnce({ roles: ["VENTAS"], permisos: [] }).mockResolvedValue({ roles: ["VENTAS"], permisos: ["identity.users.view"] });
 mount();
 await userEvent.click(await screen.findByRole("button", { name: "Quitar excepción Ver usuarios" }));
 await waitFor(() => expect(api.removeException).toHaveBeenCalledExactlyOnceWith("u", "p"));
 await waitFor(() => expect(api.getEffectivePermissions).toHaveBeenCalledTimes(2));
 expect(await within(screen.getByRole("region", { name: "Permisos efectivos" })).findByText("Ver usuarios")).toBeVisible();
 expect(within(screen.getByRole("list", { name: "Excepciones vigentes" })).queryAllByRole("listitem")).toHaveLength(0);
 expect(api.getExceptions).toHaveBeenCalledTimes(2);
 expect(api.getUser).toHaveBeenCalledTimes(2);
 expect(api.setException).not.toHaveBeenCalled();
});
