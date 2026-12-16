// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import * as api from "../api/returns-api";
import { NotificationsBell } from "./notifications-bell";

const { hasPermission } = vi.hoisted(() => ({ hasPermission: vi.fn() }));
vi.mock("@/features/auth/use-auth", () => ({ useAuth: () => ({ hasPermission }) }));
vi.mock("../api/returns-api");
afterEach(() => { cleanup(); vi.resetAllMocks(); });

const notice = { id: "n1", tipo: "DEVOLUCION_CREADA", titulo: "Nueva devolución asignada", mensaje: "Corríjalos y reenvíelos.", ruta: "/operaciones/devoluciones?detalle=d1", leida: false, fecha: "2026-12-01T13:00:00Z" };

function mount() {
  return render(<MemoryRouter><Routes><Route path="/" element={<NotificationsBell />} /><Route path="/operaciones/devoluciones" element={<p>Pantalla de devoluciones</p>} /></Routes></MemoryRouter>);
}

it("is hidden for users outside the returns process", () => {
  hasPermission.mockReturnValue(false);
  mount();
  expect(screen.queryByRole("button", { name: /Notificaciones/ })).not.toBeInTheDocument();
  expect(api.listNotifications).not.toHaveBeenCalled();
});

it("shows the unread count and opens the related detail marking the notice as read", async () => {
  const user = userEvent.setup();
  hasPermission.mockReturnValue(true);
  vi.mocked(api.listNotifications).mockResolvedValue({ no_leidas: 1, items: [notice] });
  vi.mocked(api.markNotificationRead).mockResolvedValue(undefined);
  mount();
  const bell = await screen.findByRole("button", { name: "Notificaciones, 1 sin leer" });
  await user.click(bell);
  await user.click(await screen.findByRole("button", { name: /Nueva devolución asignada/ }));
  await waitFor(() => expect(api.markNotificationRead).toHaveBeenCalledWith("n1"));
  expect(await screen.findByText("Pantalla de devoluciones")).toBeVisible();
});

it("shows a TailAdmin-style panel: header with close, read/unread rows, footer link, and closes on outside click", async () => {
  const user = userEvent.setup();
  hasPermission.mockReturnValue(true);
  vi.mocked(api.listNotifications).mockResolvedValue({ no_leidas: 1, items: [notice, { ...notice, id: "n2", titulo: "Ya vista", leida: true }] });
  render(<MemoryRouter><button type="button">Fuera</button><NotificationsBell /></MemoryRouter>);
  const bell = await screen.findByRole("button", { name: "Notificaciones, 1 sin leer" });
  expect(bell).toHaveClass("size-11", "rounded-[10px]");
  await user.click(bell);
  const panel = await screen.findByRole("dialog", { name: "Notificaciones" });
  expect(panel.querySelector('[data-read="false"] [data-unread-dot]')).not.toBeNull();
  expect(panel.querySelector('[data-read="true"] [data-unread-dot]')).toBeNull();
  expect(screen.getByRole("link", { name: "Ver todas las notificaciones" })).toHaveAttribute("href", "/operaciones/devoluciones");
  await user.click(screen.getByRole("button", { name: "Cerrar notificaciones" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  await user.click(bell);
  await screen.findByRole("dialog", { name: "Notificaciones" });
  await user.click(screen.getByRole("button", { name: "Fuera" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
});
