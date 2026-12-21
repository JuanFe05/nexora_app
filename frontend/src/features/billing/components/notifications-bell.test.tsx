// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { createRealtimeBus } from "@/features/realtime/realtime-bus";
import { RealtimeContext } from "@/features/realtime/use-realtime";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import * as api from "../api/returns-api";
import { NotificationsBell } from "./notifications-bell";

const { hasPermission } = vi.hoisted(() => ({ hasPermission: vi.fn() }));
let roles: string[] | undefined;
vi.mock("@/features/auth/use-auth", () => ({ useAuth: () => ({ roles, hasPermission }) }));
vi.mock("../api/returns-api");
afterEach(() => { roles = undefined; cleanup(); vi.resetAllMocks(); vi.useRealTimers(); });

const notice = { id: "n1", tipo: "DEVOLUCION_CREADA", titulo: "Nueva devolución asignada", mensaje: "Corríjalos y reenvíelos.", ruta: "/operaciones/devoluciones?detalle=d1", leida: false, fecha: "2026-12-01T13:00:00Z" };

function mount() {
  return render(<MemoryRouter><Routes><Route path="/" element={<NotificationsBell />} /><Route path="/operaciones/devoluciones" element={<p>Pantalla de devoluciones</p>} /></Routes></MemoryRouter>);
}

it("does not poll while realtime is online", async () => {
  vi.useFakeTimers(); hasPermission.mockReturnValue(true);
  vi.mocked(api.listNotifications).mockResolvedValue({ no_leidas: 0, items: [] });
  const bus = createRealtimeBus();
  const view = (status: "online" | "offline") => <MemoryRouter><RealtimeContext.Provider value={{ status, subscribe: bus.subscribe }}><NotificationsBell /></RealtimeContext.Provider></MemoryRouter>;
  const { rerender } = render(view("online"));
  await act(() => vi.advanceTimersByTimeAsync(300001));
  expect(api.listNotifications).toHaveBeenCalledTimes(1);
  rerender(view("offline"));
  await act(() => vi.advanceTimersByTimeAsync(300001));
  expect(api.listNotifications).toHaveBeenCalledTimes(2);
  rerender(view("online"));
  await act(() => vi.advanceTimersByTimeAsync(300001));
  expect(api.listNotifications).toHaveBeenCalledTimes(2);
});

it("coalesces created and read events without waiting for polling", async () => {
  vi.useFakeTimers(); hasPermission.mockReturnValue(true);
  vi.mocked(api.listNotifications).mockResolvedValue({ no_leidas: 0, items: [] });
  const bus = createRealtimeBus();
  render(<MemoryRouter><RealtimeContext.Provider value={{ status: "online", subscribe: bus.subscribe }}><NotificationsBell /></RealtimeContext.Provider></MemoryRouter>);
  await act(() => vi.advanceTimersByTimeAsync(0)); expect(api.listNotifications).toHaveBeenCalledTimes(1);
  vi.mocked(api.listNotifications).mockResolvedValue({ no_leidas: 1, items: [notice] });
  act(() => { bus.emit({ type: "notification.created", data: {} }); bus.emit({ type: "notification.created", data: {} }); });
  await act(() => vi.advanceTimersByTimeAsync(299)); expect(api.listNotifications).toHaveBeenCalledTimes(1);
  await act(() => vi.advanceTimersByTimeAsync(1)); expect(api.listNotifications).toHaveBeenCalledTimes(2);
  expect(screen.getByRole("button", { name: "Notificaciones, 1 sin leer" })).toBeVisible();
  vi.mocked(api.listNotifications).mockResolvedValue({ no_leidas: 0, items: [{ ...notice, leida: true }] });
  act(() => bus.emit({ type: "notification.read", data: { ids: [notice.id] } }));
  await act(() => vi.advanceTimersByTimeAsync(300)); expect(api.listNotifications).toHaveBeenCalledTimes(3);
  expect(screen.getByRole("button", { name: "Notificaciones" })).toBeVisible();
});

it("renders richer notification details in the existing panel", async () => {
  hasPermission.mockReturnValue(true);
  vi.mocked(api.listNotifications).mockResolvedValue({ no_leidas: 1, items: [{ ...notice, datos: { tipo_registro: "ADMISION", numero: "456", paciente: "Paciente Uno", empresa: "EPS Uno", creada_por: "Auxiliar Uno", id_devolucion: "d1", ciclo: 1 } }] });
  mount(); await userEvent.setup().click(await screen.findByRole("button", { name: "Notificaciones, 1 sin leer" }));
  expect(await screen.findByText("Admisión 456")).toBeVisible();
  expect(screen.getByText("Paciente: Paciente Uno")).toBeVisible();
  expect(screen.getByText("Empresa / EPS: EPS Uno")).toBeVisible();
  expect(screen.getByText("Creada por: Auxiliar Uno")).toBeVisible();
});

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

it.each([{ assignedRoles: ["AUX_ASESORES"] }, { assignedRoles: [] }])("omits unavailable or masked notification creator for roles %j", async ({ assignedRoles }) => {
 roles = assignedRoles; hasPermission.mockReturnValue(true);
 vi.mocked(api.listNotifications).mockResolvedValue({ no_leidas: 1, items: [{ ...notice, datos: { tipo_registro: "ADMISION", numero: "456", paciente: "Paciente Uno", empresa: "EPS Uno", creada_por: assignedRoles.length ? "Auxiliar Uno" : null, id_devolucion: "d1", ciclo: 1 } }] });
 mount(); await userEvent.setup().click(await screen.findByRole("button", { name: "Notificaciones, 1 sin leer" }));
 expect(await screen.findByText("Admisión 456")).toBeVisible();
 expect(screen.queryByText(/Creada por:/)).toBeNull();
});
