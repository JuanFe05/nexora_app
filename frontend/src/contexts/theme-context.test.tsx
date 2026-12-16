// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AuthContext, type AuthContextValue } from "@/features/auth/auth-context";
import type { AuthUser } from "@/features/auth/types";
import ThemeToggleButton from "@/components/shared/header/theme-toggler";
import { ThemeProvider } from "./theme-context";

const save = vi.hoisted(() => vi.fn());
vi.mock("@/features/profile/api/profile-api", () => ({ saveThemePreference: save }));

const user = (id: string, tema?: AuthUser["tema"]): AuthUser => ({ id, nombre_usuario: id, correo: `${id}@x.co`, nombre_completo: id, tema });
const authValue = (u: AuthUser | null): AuthContextValue => ({ status: u ? "authenticated" : "anonymous", user: u, roles: [], permissions: [], login: vi.fn(), logout: vi.fn(), logoutAll: vi.fn(), reloadPrincipal: vi.fn(), hasPermission: () => true });
const app = (u: AuthUser | null): ReactNode => <AuthContext value={authValue(u)}><ThemeProvider><ThemeToggleButton /></ThemeProvider></AuthContext>;

beforeEach(() => { localStorage.clear(); document.documentElement.classList.remove("dark"); save.mockReset(); save.mockResolvedValue({}); });
afterEach(cleanup);

it("el valor del servidor prevalece sobre la caché local de otro usuario o equipo", () => {
  localStorage.setItem("theme-mode", "light");
  localStorage.setItem("nexora:theme:u1", "light");
  render(app(user("u1", "dark")));
  expect(document.documentElement).toHaveClass("dark");
  expect(localStorage.getItem("nexora:theme:u1")).toBe("dark");
  expect(save).not.toHaveBeenCalled();
});

it("sin preferencia guardada usa el predeterminado claro y no hereda la caché de otro usuario", () => {
  localStorage.setItem("theme-mode", "dark");
  localStorage.setItem("nexora:theme:other", "dark");
  render(app(user("u2", null)));
  expect(document.documentElement).not.toHaveClass("dark");
  expect(save).not.toHaveBeenCalled();
});

it("al cambiar aplica de inmediato, guarda en el servidor y actualiza la caché del usuario", async () => {
  render(app(user("u1", "light")));
  await userEvent.setup().click(screen.getByRole("button", { name: "Activar tema oscuro" }));
  expect(document.documentElement).toHaveClass("dark");
  expect(localStorage.getItem("nexora:theme:u1")).toBe("dark");
  await waitFor(() => expect(save).toHaveBeenCalledWith("dark"));
});

it("sin sesión no llama al servidor; un fallo de guardado conserva el cambio local", async () => {
  render(app(null));
  await userEvent.setup().click(screen.getByRole("button", { name: "Activar tema oscuro" }));
  expect(save).not.toHaveBeenCalled();
  cleanup();
  save.mockRejectedValue(new Error("offline"));
  localStorage.clear();
  render(app(user("u3", "light")));
  await userEvent.setup().click(screen.getByRole("button", { name: "Activar tema oscuro" }));
  await waitFor(() => expect(save).toHaveBeenCalled());
  expect(document.documentElement).toHaveClass("dark");
});
