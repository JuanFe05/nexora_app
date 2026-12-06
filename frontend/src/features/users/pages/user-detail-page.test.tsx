// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/shared/toast/toast-provider";
import * as api from "../api/user-access-api";
import * as users from "../api/users-api";
import UserDetailPage from "./user-detail-page";
vi.mock("../api/user-access-api", { spy: true });
vi.mock("../api/users-api", { spy: true });
vi.mock("../api/role-options", () => ({ loadRoleOptions: async () => [{ id: "r", codigo: "VENTAS", nombre: "Ventas" }] }));
vi.mock("@/features/roles/api/permission-options", () => ({ loadPermissionOptions: async () => [{ id: "p", codigo: "identity.users.view", nombre: "Ver usuarios", modulo: "identity", descripcion: null }] }));
vi.mock("@/features/auth/use-auth", () => ({ useAuth: () => ({ hasPermission: () => true }) }));
afterEach(cleanup);
beforeEach(() => {
 vi.clearAllMocks();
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
