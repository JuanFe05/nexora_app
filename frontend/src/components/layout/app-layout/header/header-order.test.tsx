// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { SidebarProvider } from "@/components/ui/sidebar";
import { ThemeProvider } from "@/contexts/theme-context";
import AppHeader from "./index";

vi.mock("@/features/auth/use-auth", () => ({ useAuth: () => ({ hasPermission: () => true, logout: vi.fn(), user: { id: "1", nombre_usuario: "admin", nombre_completo: "A N", primer_nombre: "A", primer_apellido: "N", correo: "a@b.co" } }) }));
vi.mock("@/features/billing/api/returns-api", () => ({ listNotifications: () => Promise.resolve({ no_leidas: 2, items: [] }), markNotificationRead: vi.fn(), markAllNotificationsRead: vi.fn() }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
afterEach(cleanup);

it("ordena los controles apariencia → notificaciones → perfil y la campana mide igual que el tema", async () => {
  render(<MemoryRouter><ThemeProvider><SidebarProvider><AppHeader /></SidebarProvider></ThemeProvider></MemoryRouter>);
  const theme = screen.getByRole("button", { name: /Activar tema/ });
  const bell = await screen.findByRole("button", { name: /Notificaciones, 2 sin leer/ });
  const menu = screen.getByRole("button", { name: /Menú de usuario/ });
  const follows = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  expect(follows(theme, bell)).toBe(true);
  expect(follows(bell, menu)).toBe(true);
  for (const cls of ["size-11", "rounded-[10px]"]) { expect(bell).toHaveClass(cls); expect(theme).toHaveClass(cls); expect(menu.querySelector('[data-slot="user-avatar"]')).toHaveClass(cls); }
});
