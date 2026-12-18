// @vitest-environment jsdom
import { ToastProvider } from "@/components/shared/toast/toast-provider";
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/http/api-error";
import { PERMISSIONS as P } from "@/features/auth/permissions";
import { useAuth } from "@/features/auth/use-auth";
import * as api from "../api/users-api";
import { loadRoleOptions } from "../api/role-options";
import type { User } from "../types";
import UsersPage from "./users-page";
import { MemoryRouter, useLocation } from "react-router";
const renderPage = () => render(<ToastProvider><MemoryRouter><UsersPage /></MemoryRouter></ToastProvider>);
import { expectAdminPage } from "./admin-page-test-helpers";
import { choosePageSize } from "@/components/shared/data-table/page-size-test-helper";

vi.mock("../api/users-api", () => ({ listUsers: vi.fn(), createUser: vi.fn(), updateUser: vi.fn(), deleteUser: vi.fn(), assignUserRole: vi.fn(), revokeUserRole: vi.fn() }));
vi.mock("../api/role-options", () => ({ loadRoleOptions: vi.fn() }));
vi.mock("@/features/auth/use-auth", () => ({ useAuth: vi.fn() }));
function permissions(codes: string[]) {
  vi.mocked(useAuth).mockReturnValue({ hasPermission: (code: string) => codes.includes(code) } as ReturnType<typeof useAuth>);
}
const ana: User = { id: "u", nombre_usuario: "ana", correo: "ana@example.org", primer_nombre: "Ana", primer_apellido: "Sol", segundo_nombre: null, segundo_apellido: null, numero_telefono: null, estado: "activo", roles: ["ADMINISTRADOR"] };
beforeEach(() => {
  vi.resetAllMocks();
  permissions(Object.values(P));
  vi.mocked(api.listUsers).mockResolvedValue({ items: [ana], total: 101 });
  vi.mocked(api.createUser).mockResolvedValue(ana);
  vi.mocked(api.updateUser).mockResolvedValue({ ...ana, primer_nombre: "Luz" });
  vi.mocked(api.assignUserRole).mockResolvedValue(ana);
  vi.mocked(api.deleteUser).mockResolvedValue(undefined);
  vi.mocked(api.revokeUserRole).mockResolvedValue(undefined);
  vi.mocked(loadRoleOptions).mockResolvedValue([{ id: "admin", codigo: "ADMINISTRADOR", nombre: "Administrador" }, { id: "billing", codigo: "FACTURACION", nombre: "Facturación" }] as never);
});
afterEach(() => { cleanup(); vi.useRealTimers(); document.documentElement.classList.remove("dark"); });
async function openEdit() {
  renderPage();
  await userEvent.click(await screen.findByRole("button", { name: "Editar ana" }));
  return screen.findByRole("dialog");
}
async function fillCreate() {
  await userEvent.click(screen.getByRole("button", { name: "Nuevo usuario" }));
  for (const [label, value] of [["Nombre de usuario", "nueva"], ["Correo", "nueva@example.org"], ["Primer nombre", "Nueva"], ["Primer apellido", "Sol"], ["Contraseña", "Abc123!x"], ["Confirmar contraseña", "Abc123!x"]]) {
    fireEvent.change(screen.getByLabelText(new RegExp(`^${label}`)), { target: { value } });
  }
}
describe("Usuarios", () => {
  it("uses a moderately wider responsive dialog and concise help", async () => {
    renderPage();
    await userEvent.click(screen.getByRole("button", { name: "Nuevo usuario" }));
    expect(screen.getByRole("dialog")).toHaveClass("sm:max-w-[900px]", "max-w-[calc(100%-2rem)]");
    expect(screen.getByLabelText(/^Contraseña/)).toHaveAccessibleDescription(/^Entre 6 y 24 caracteres\./);
    expect(screen.queryByText(/Solo se establece al crear/)).not.toBeInTheDocument();
    const list = screen.getByRole("list", { name: "Requisitos de contraseña" });
    for (const text of ["Entre 6 y 24 caracteres.", "Al menos una letra mayúscula.", "Al menos una letra minúscula.", "Al menos un número.", "Al menos un carácter especial (@, #, $, %, &, !)."]) expect(within(list).getByText(text, { exact: true })).toBeVisible();
  });
  it("toggles both secrets independently and resets visibility when cleared, reset or submitted", async () => {
    renderPage();
    await fillCreate();
    for (const [field, label] of [[screen.getByLabelText(/^Contraseña/), "contraseña"], [screen.getByLabelText(/^Confirmar contraseña/), "confirmación de contraseña"]] as const) {
      const button = screen.getByRole("button", { name: `Mostrar ${label}` });
      expect(button).toHaveAttribute("aria-pressed", "false");
      await userEvent.click(button);
      expect(field).toHaveAttribute("type", "text");
      expect(button).toHaveAccessibleName(`Ocultar ${label}`);
      expect(button).toHaveAttribute("aria-pressed", "true");
      await userEvent.clear(field);
      expect(field).toHaveAttribute("type", "password");
      expect(button).toHaveAttribute("aria-pressed", "false");
      fireEvent.change(field, { target: { value: "Abc123!x" } });
      await userEvent.click(button);
    }
    const password = screen.getByLabelText(/^Contraseña/) as HTMLInputElement;
    act(() => password.form!.reset());
    for (const field of [password, screen.getByLabelText(/^Confirmar contraseña/)]) { expect(field).toHaveValue(""); expect(field).toHaveAttribute("type", "password"); }
    expect(screen.queryByText("Las contraseñas coinciden.")).not.toBeInTheDocument();
    for (const field of [password, screen.getByLabelText(/^Confirmar contraseña/)]) fireEvent.change(field, { target: { value: "Abc123!x" } });
    await userEvent.click(screen.getByRole("button", { name: "Mostrar contraseña" }));
    await userEvent.click(screen.getByRole("button", { name: "Mostrar confirmación de contraseña" }));
    vi.mocked(api.createUser).mockRejectedValueOnce(new ApiError(409, "Duplicado", null));
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await screen.findByRole("alert");
    for (const field of [screen.getByLabelText(/^Contraseña/), screen.getByLabelText(/^Confirmar contraseña/)]) { expect(field).toHaveValue(""); expect(field).toHaveAttribute("type", "password"); }
  });
  it("shows unmet requirements after blur or submit and computes matching live without serializing secrets", async () => {
    renderPage();
    await userEvent.click(screen.getByRole("button", { name: "Nuevo usuario" }));
    const password = screen.getByLabelText(/^Contraseña/);
    const confirmation = screen.getByLabelText(/^Confirmar contraseña/);
    const list = screen.getByRole("list", { name: "Requisitos de contraseña" });
    fireEvent.change(password, { target: { value: "abc12!" } });
    expect(within(list).getByText("pendiente")).toBeInTheDocument();
    fireEvent.blur(password);
    expect(within(list).getByText("incumplido").closest("li")).toHaveClass("text-red-600", "dark:text-red-400");
    fireEvent.change(password, { target: { value: "Abc123!x" } });
    fireEvent.change(confirmation, { target: { value: "Abc123!y" } });
    expect(screen.getByText("Las contraseñas no coinciden.")).toHaveClass("text-red-600", "dark:text-red-400");
    expect(confirmation).toHaveAccessibleDescription("Las contraseñas no coinciden.");
    fireEvent.change(confirmation, { target: { value: "Abc123!x" } });
    expect(screen.getByText("Las contraseñas coinciden.")).toHaveClass("text-green-600", "dark:text-green-400");
    expect(screen.queryByText("Las contraseñas no coinciden.")).not.toBeInTheDocument();
    fireEvent.change(password, { target: { value: "Abc123!y" } });
    expect(screen.getByText("Las contraseñas no coinciden.")).toBeVisible();
    expect(document.body.innerHTML).not.toContain("Abc123!x"); expect(document.body.innerHTML).not.toContain("Abc123!y");
    expect(password).not.toHaveAttribute("value"); expect(confirmation).not.toHaveAttribute("value");
    expect(api.createUser).not.toHaveBeenCalled(); expect(api.assignUserRole).not.toHaveBeenCalled();
    act(() => (password as HTMLInputElement).form!.reset());
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(within(list).getAllByText("incumplido")).toHaveLength(5);
    expect(api.createUser).not.toHaveBeenCalled();
  });
  it("never loads roles in creation", async () => {
    renderPage(); await fillCreate();
    expect(screen.queryByRole("group", { name: "Roles" })).not.toBeInTheDocument();
    expect(loadRoleOptions).not.toHaveBeenCalled();
  });
  it("keeps the Nuevo usuario name with a decorative plus and groups fields", async () => {
    renderPage();
    const button = screen.getByRole("button", { name: "Nuevo usuario" });
    expect(button.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    await fillCreate();
    for (const section of ["Cuenta", "Datos personales", "Acceso"]) expect(screen.getByRole("group", { name: section })).toBeVisible();
    const confirmation = screen.getByLabelText(/^Confirmar contraseña/);
    expect(confirmation).toHaveAttribute("type", "password");
    expect(confirmation).toHaveAttribute("autocomplete", "new-password");
    expect(confirmation).toBeRequired();
    expect(confirmation).not.toHaveAttribute("value");
    expect(document.body.innerHTML).not.toContain("Abc123!x");
  });
  it.each(["", "Abc123!y"])("rejects missing/mismatching confirmation (%s), describes the error and focuses it without mutations", async value => {
    renderPage();
    await fillCreate();
    const confirmation = screen.getByLabelText(/^Confirmar contraseña/);
    fireEvent.change(confirmation, { target: { value } });
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(confirmation).toHaveAccessibleDescription("Las contraseñas no coinciden.");
    expect(confirmation).toHaveAttribute("aria-invalid", "true");
    expect(confirmation).toHaveFocus();
    expect(api.createUser).not.toHaveBeenCalled();
    expect(api.assignUserRole).not.toHaveBeenCalled();
    expect(api.listUsers).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText(/^Contraseña/)).toHaveValue("Abc123!x");
  });
  it("clears both secrets immediately on submission without assigning roles", async () => {
    let resolve!: (value: User) => void;
    vi.mocked(api.createUser).mockImplementation(() => new Promise<User>(done => { resolve = done; }));
    renderPage();
    await fillCreate();
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(screen.getByLabelText(/^Contraseña/)).toHaveValue("");
    expect(screen.getByLabelText(/^Confirmar contraseña/)).toHaveValue("");
    expect(api.createUser).toHaveBeenCalledExactlyOnceWith({ nombre_usuario: "nueva", correo: "nueva@example.org", primer_nombre: "NUEVA", primer_apellido: "SOL", contrasena: "Abc123!x" });
    await act(async () => resolve(ana));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.assignUserRole).not.toHaveBeenCalled();
  });
  it("resets both uncontrolled secrets and the live requirements", async () => {
    renderPage();
    await fillCreate();
    const password = screen.getByLabelText(/^Contraseña/) as HTMLInputElement;
    const confirmation = screen.getByLabelText(/^Confirmar contraseña/);
    act(() => password.form?.reset());
    expect(password).toHaveValue("");
    expect(confirmation).toHaveValue("");
    expect(within(screen.getByRole("list", { name: "Requisitos de contraseña" })).getAllByText("pendiente")).toHaveLength(5);
    expect(api.createUser).not.toHaveBeenCalled();
  });
  it("edits only account, personal data and access with prefilled values", async () => {
    await openEdit();
    for (const name of ["Cuenta", "Datos personales", "Acceso"]) expect(screen.getByRole("group", { name })).toBeVisible();
    expect(screen.getByLabelText(/^Nombre de usuario/)).toHaveValue("ana");
    expect(screen.getByLabelText(/^Correo/)).toHaveValue(ana.correo);
    expect(screen.queryByRole("group", { name: "Roles" })).not.toBeInTheDocument();
    expect(within(screen.getByRole("dialog")).queryByLabelText(/contraseña/i)).not.toBeInTheDocument();
    expect(loadRoleOptions).not.toHaveBeenCalled();
  });
  it("actualiza requisitos en creación sin serializar secretos y reinicia al cerrar", async () => {
    const user = userEvent.setup(); renderPage();
    await user.click(screen.getByRole("button", { name: "Nuevo usuario" }));
    const password = screen.getByLabelText(/^Contraseña/);
    const list = screen.getByRole("list", { name: "Requisitos de contraseña" });
    expect(within(list).getAllByText("pendiente")).toHaveLength(5);
    await user.type(password, "Abc123!x");
    expect(within(list).getAllByText("cumplido")).toHaveLength(5);
    expect(password).toHaveAccessibleDescription(/Entre 6 y 24 caracteres/);
    expect(password).not.toHaveAttribute("value");
    expect(document.body.innerHTML).not.toContain("Abc123!x");
    await user.clear(password); await user.type(password, "abc12!");
    expect(within(list).getAllByText("cumplido")).toHaveLength(4);
    expect(within(list).getAllByText("pendiente")).toHaveLength(1);
    await user.clear(password);
    expect(within(list).getAllByText("pendiente")).toHaveLength(5);
    await user.type(screen.getByLabelText(/^Confirmar contraseña/), "Abc123!x");
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Nuevo usuario" }));
    expect(within(screen.getByRole("list", { name: "Requisitos de contraseña" })).getAllByText("pendiente")).toHaveLength(5);
    expect(screen.getByLabelText(/^Confirmar contraseña/)).toHaveValue("");
    expect(api.createUser).not.toHaveBeenCalled();
  });
  it.each([false, true])("shares the administration structure and renders separate names, text-only role badges and semantic status (dark=%s)", async dark => {
    document.documentElement.classList.toggle("dark", dark);
    renderPage();
    expect(await screen.findByRole("button", { name: "Editar ana" })).toBeVisible();
    expect(screen.getAllByRole("heading", { name: "Usuarios" })).toHaveLength(1);
    const table = screen.getByRole("table", { name: "Usuarios" });
    expectAdminPage("Administración de usuarios", "Usuarios", "Gestiona las cuentas, los estados y los roles de acceso.", ["Usuario", "Nombre completo", "Correo electrónico", "Roles", "Estado", "Acciones"], "Nuevo usuario");
    const row = within(table).getByText("ana").closest("tr")!;
    const cells = within(row).getAllByRole("cell");
    expect(cells[0]).toHaveTextContent(/^ana$/);
    expect(within(cells[0]).getByText("ana")).toHaveClass("font-medium");
    expect(cells[1]).toHaveTextContent(/^Ana Sol$/);
    expect(cells[2]).toHaveTextContent(/^ana@example.org$/);
    const badge = within(cells[3]).getByText("ADMINISTRADOR");
    expect(badge).toHaveAttribute("data-variant", "brand");
    expect(badge.querySelector("svg")).toBeNull();
    expect(badge.parentElement).toHaveClass("flex", "flex-wrap", "gap-1.5");
    expect(within(cells[4]).getByText("Activo")).toHaveAttribute("data-variant", "success");
    expect(screen.getByRole("button", { name: "Eliminar ana" })).toBeVisible();
    expect(screen.getByText("Mostrando 1 a 10 de 101 registros")).toBeVisible();
  });
  it("renders every nonempty name part, empty-name fallback, multiple text badges and inactive status", async () => {
    vi.mocked(api.listUsers).mockResolvedValue({ items: [
      { ...ana, segundo_nombre: "Luz", segundo_apellido: "Mar", roles: ["ADMINISTRADOR", "ESTADISTICA"] },
      { ...ana, id: "empty", nombre_usuario: "sin-nombre", primer_nombre: "", primer_apellido: "", roles: [], estado: "inactivo" },
    ], total: 2 });
    renderPage();
    const full = (await screen.findByText("Ana Luz Sol Mar")).closest("tr")!;
    const badges = full.querySelectorAll('[data-variant="brand"]');
    expect(Array.from(badges).map(badge => badge.textContent)).toEqual(["ADMINISTRADOR", "ESTADISTICA"]);
    for (const badge of badges) expect(badge.querySelector("svg")).toBeNull();
    const empty = screen.getByText("sin-nombre").closest("tr")!;
    expect(within(empty).getAllByRole("cell")[1]).toHaveTextContent(/^—$/);
    expect(within(empty).getByText("Sin roles")).toHaveClass("text-gray-500", "dark:text-gray-400");
    expect(within(empty).getByText("Inactivo")).toHaveAttribute("data-variant", "error");
  });
  it("debounces search and forwards server pagination and page size", async () => {
    vi.useFakeTimers();
    renderPage();
    await act(async () => {});
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "ana" } });
    await act(async () => { vi.advanceTimersByTime(299); });
    expect(api.listUsers).toHaveBeenCalledTimes(1);
    await act(async () => { vi.advanceTimersByTime(1); });
    expect(api.listUsers).toHaveBeenLastCalledWith(expect.objectContaining({ q: "ana", limit: 10, offset: 0 }));
    fireEvent.click(screen.getByRole("button", { name: "Página siguiente" }));
    await act(async () => {});
    expect(api.listUsers).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 10 }));
    vi.useRealTimers(); // the Select needs real timers; the debounce was already verified
    for (const size of [25, 50, 100, 10]) {
      await choosePageSize(size);
      await act(async () => {});
      expect(api.listUsers).toHaveBeenLastCalledWith(expect.objectContaining({ limit: size, offset: 0, q: "ana" }));
    }
  });
  it("validates fields accessibly and focuses the first invalid field without a request", async () => {
    renderPage();
    await userEvent.click(screen.getByRole("button", { name: "Nuevo usuario" }));
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(screen.getByLabelText(/^Nombre de usuario/)).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText(/^Nombre de usuario/)).toHaveFocus();
    expect(screen.getAllByText("Este campo es obligatorio.")).toHaveLength(4);
    expect(api.createUser).not.toHaveBeenCalled();
  });
  it("creates, closes and reloads with a status message", async () => {
    renderPage();
    await fillCreate();
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(api.createUser).toHaveBeenCalledWith({ nombre_usuario: "nueva", correo: "nueva@example.org", primer_nombre: "NUEVA", primer_apellido: "SOL", contrasena: "Abc123!x" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(within(screen.getByRole("region", { name: "Notificaciones" })).getByText("Usuario creado correctamente.").closest("[data-toast]")).toHaveAttribute("role", "status");
    expect(api.listUsers).toHaveBeenCalledTimes(2);
  });
  it("shows backend duplicate detail and clears the password on create failure", async () => {
    vi.mocked(api.createUser).mockRejectedValue(new ApiError(409, "El nombre de usuario o el correo ya estan registrados", null));
    renderPage();
    await fillCreate();
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("El nombre de usuario o el correo ya estan registrados");
    expect(screen.getByRole("dialog")).toBeVisible();
    expect(screen.getByLabelText(/^Contraseña/)).toHaveValue("");
    expect(screen.getByLabelText(/^Confirmar contraseña/)).toHaveValue("");
    expect(within(screen.getByRole("list", { name: "Requisitos de contraseña" })).getAllByText("pendiente")).toHaveLength(5);
  });
  it("sends only changed fields and never mutates roles", async () => {
    await openEdit();
    fireEvent.change(screen.getByLabelText(/^Primer nombre/), { target: { value: "Luz" } });
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.updateUser).toHaveBeenCalledExactlyOnceWith("u", { primer_nombre: "LUZ" });
    expect(api.assignUserRole).not.toHaveBeenCalled(); expect(api.revokeUserRole).not.toHaveBeenCalled();
    expect(loadRoleOptions).not.toHaveBeenCalled();
  });
  it("skips PATCH for unchanged fields", async () => {
    await openEdit(); await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.updateUser).not.toHaveBeenCalled(); expect(api.assignUserRole).not.toHaveBeenCalled(); expect(api.revokeUserRole).not.toHaveBeenCalled();
  });
  it("rejects clearing stored optional fields without mutations", async () => {
    vi.mocked(api.listUsers).mockResolvedValue({ items: [{ ...ana, segundo_nombre: "LUZ", segundo_apellido: "MAR", numero_telefono: "3001234567" }], total: 1 });
    await openEdit();
    for (const label of ["Segundo nombre", "Segundo apellido", "Teléfono"]) fireEvent.change(screen.getByLabelText(new RegExp("^" + label)), { target: { value: "" } });
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(screen.getAllByText("El backend no permite vaciar este campo; conserva su valor o escribe uno nuevo.")).toHaveLength(3);
    expect(api.updateUser).not.toHaveBeenCalled(); expect(api.assignUserRole).not.toHaveBeenCalled(); expect(api.revokeUserRole).not.toHaveBeenCalled();
    expect(api.listUsers).toHaveBeenCalledTimes(1);
  });
  it("shows 422 field messages without echoing passwords", async () => {
    vi.mocked(api.createUser).mockRejectedValue(new ApiError(422, "raw secret", { detail: [{ loc: ["body", "correo"], msg: "raw secret" }] }));
    renderPage();
    await fillCreate();
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(await screen.findByText("Revisa este campo.")).toBeVisible();
    expect(screen.getByLabelText(/^Correo/)).toHaveAttribute("aria-invalid", "true");
    expect(screen.queryByText(/raw secret/)).not.toBeInTheDocument();
  });
  it("does not depend on the role catalog to save account data", async () => {
    vi.mocked(loadRoleOptions).mockRejectedValue(new Error("unavailable"));
    await openEdit(); fireEvent.change(screen.getByLabelText(/^Correo/), { target: { value: "new@example.org" } });
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(api.updateUser).toHaveBeenCalledExactlyOnceWith("u", { correo: "new@example.org" }));
    expect(loadRoleOptions).not.toHaveBeenCalled();
  });
  it("cancel never deletes; confirm shows last-admin conflict and keeps the dialog open", async () => {
    vi.mocked(api.deleteUser).mockRejectedValue(new ApiError(409, "No se puede dejar al sistema sin un administrador activo", null));
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Eliminar ana" }));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("ana");
    expect(api.deleteUser).not.toHaveBeenCalled();
    expect(screen.getByRole("alertdialog")).toHaveTextContent("La cuenta y sus accesos se eliminarán permanentemente. Esta acción no se puede deshacer.");
    expect(screen.getByRole("alertdialog").querySelector(".lucide-triangle-alert")).not.toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(api.deleteUser).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Eliminar ana" }));
    await userEvent.click(screen.getByRole("button", { name: "Eliminar usuario" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No se puede dejar al sistema sin un administrador activo");
    expect(screen.getByRole("alertdialog")).toBeVisible();
  });
  it("deletes and clamps a now-empty last page", async () => {
    vi.mocked(api.listUsers).mockResolvedValue({ items: [ana], total: 11 });
    renderPage();
    await screen.findByRole("button", { name: "Eliminar ana" });
    await userEvent.click(screen.getByRole("button", { name: "Página siguiente" }));
    await userEvent.click(await screen.findByRole("button", { name: "Eliminar ana" }));
    vi.mocked(api.listUsers).mockResolvedValue({ items: [ana], total: 10 });
    await userEvent.click(screen.getByRole("button", { name: "Eliminar usuario" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    await waitFor(() => expect(api.listUsers).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 0 })));
    expect(within(screen.getByRole("region", { name: "Notificaciones" })).getByText("Usuario eliminado correctamente.").closest("[data-toast]")).toHaveAttribute("role", "status");
  });
  it("shows empty state and server error with retry through DataTable", async () => {
    vi.mocked(api.listUsers).mockRejectedValueOnce(new ApiError(403, "No tienes permisos para consultar usuarios.", null)).mockResolvedValue({ items: [], total: 0 });
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("No tienes permisos");
    await userEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText("No hay usuarios")).toBeVisible();
  });
});

function Location() { return <span data-testid="location">{useLocation().pathname}</span>; }
it("opens access modal without navigation with icon-only accessible action", async () => {
 permissions([P.usersView]);
 render(<ToastProvider><MemoryRouter initialEntries={["/configuracion/usuarios"]}><UsersPage /><Location /></MemoryRouter></ToastProvider>);
 const action = await screen.findByRole("button", { name: "Gestionar accesos de ana" });
 expect(action.textContent).toBe("");
 expect(action.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
 expect(screen.queryByRole("button", { name: /Permisos de/ })).not.toBeInTheDocument();
 await userEvent.click(action);
 expect(await screen.findByRole("dialog")).toHaveTextContent("Accesos de usuario");
 expect(screen.getByTestId("location")).toHaveTextContent("/configuracion/usuarios");
 expect(api.updateUser).not.toHaveBeenCalled();
});
