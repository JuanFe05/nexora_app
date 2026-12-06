// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import Catalog from "./permission-catalog-page";
const granted = vi.hoisted(() => ({ codes: [] as string[] }));
vi.mock("@/features/auth/use-auth", () => ({ useAuth: () => ({ hasPermission: (code: string) => granted.codes.includes(code) }) }));
vi.mock("@/components/shared/toast/use-toast", () => ({ useToast: () => ({ success: vi.fn(), info: vi.fn(), error: vi.fn() }) }));
vi.mock("@/features/roles/api/permission-options", () => ({ loadPermissionOptions: async () => [{ id: "p", codigo: "identity.users.view", nombre: "Ver usuarios", modulo: "identity", descripcion: null }, { id: "s", codigo: "sales.view", nombre: "Ver ventas", modulo: "sales", descripcion: null }] }));
afterEach(() => { cleanup(); granted.codes = []; });
it("groups the full catalog by module and searches without offering role creation", async () => {
 render(<Catalog />);
 expect(screen.getByRole("status")).toHaveTextContent("Cargando");
 expect(await screen.findByRole("heading", { name: "identity" })).toBeVisible();
 expect(screen.getByRole("heading", { name: "sales" })).toBeVisible();
 fireEvent.change(screen.getByRole("searchbox"), { target: { value: "usuarios" } });
 expect(screen.getByText("Ver usuarios")).toBeVisible();
 expect(screen.queryByText("Ver ventas")).not.toBeInTheDocument();
 expect(screen.queryByRole("button", { name: "Nuevo rol" })).not.toBeInTheDocument();
});
it("offers creating, editing and deleting permissions only with their own permission", async () => {
 render(<Catalog />);
 await screen.findByRole("heading", { name: "identity" });
 expect(screen.queryByRole("button", { name: "Nuevo permiso" })).not.toBeInTheDocument();
 expect(screen.queryByRole("button", { name: /Editar permiso/ })).not.toBeInTheDocument();
 cleanup();
 granted.codes = ["identity.permissions.create", "identity.permissions.update", "identity.permissions.delete"];
 render(<Catalog />);
 await screen.findByRole("heading", { name: "identity" });
 expect(screen.getByRole("button", { name: "Editar permiso Ver usuarios" })).toBeVisible();
 expect(screen.getByRole("button", { name: "Eliminar permiso Ver ventas" })).toBeVisible();
 fireEvent.click(screen.getByRole("button", { name: "Nuevo permiso" }));
 expect(await screen.findByRole("dialog")).toBeVisible();
});
