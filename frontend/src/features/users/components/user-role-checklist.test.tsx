// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/shared/toast/toast-provider";
import { UserRoleChecklist } from "./user-role-checklist";

afterEach(cleanup);
const props = { catalog: [{ id: "admin", codigo: "ADMIN", nombre: "ADMINISTRADOR" }], selected: ["LEGACY"], onChange: vi.fn(), loading: false, error: null, onRetry: vi.fn() };
it("retains code selection, checkbox keyboard semantics and the outside-catalog notice", async () => {
  const onChange = vi.fn();
  const { rerender } = render(<UserRoleChecklist {...props} onChange={onChange} />);
  const role = screen.getByRole("checkbox", { name: "ADMINISTRADOR" });
  expect(screen.getByText("Roles fuera del catálogo actual (se conservarán): LEGACY.")).toBeVisible();
  role.focus(); await userEvent.keyboard("[Space]");
  expect(onChange).toHaveBeenLastCalledWith(["LEGACY", "ADMIN"]);
  rerender(<UserRoleChecklist {...props} selected={["LEGACY", "ADMIN"]} onChange={onChange} />);
  expect(role).toBeChecked();
  expect(role.closest("label")).toHaveClass("border-brand-500", "bg-brand-50", "dark:bg-brand-500/10");
  await userEvent.click(role);
  expect(onChange).toHaveBeenLastCalledWith(["LEGACY"]);
});
it("preserves loading, safe error/retry and empty states", async () => {
  const onRetry = vi.fn();
  const { rerender } = render(<ToastProvider><UserRoleChecklist {...props} loading /></ToastProvider>);
  expect(screen.getByRole("status")).toHaveTextContent("Cargando roles…");
  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  rerender(<ToastProvider><UserRoleChecklist {...props} error="No tienes permisos para consultar roles." onRetry={onRetry} /></ToastProvider>);
  expect(within(screen.getByRole("region", { name: "Notificaciones" })).getByRole("alert")).toHaveTextContent("No tienes permisos para consultar roles.");
  expect(screen.getByRole("group", { name: "Roles" })).not.toHaveTextContent("No tienes permisos para consultar roles.");
  await userEvent.click(screen.getByRole("button", { name: "Reintentar roles" }));
  expect(onRetry).toHaveBeenCalledTimes(1);
  rerender(<ToastProvider><UserRoleChecklist {...props} catalog={[]} selected={[]} /></ToastProvider>);
  expect(screen.getByText("No hay roles disponibles.")).toBeVisible();
  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
});
it("preserves the permission notice instead of offering unauthorized selection", () => {
  render(<UserRoleChecklist {...props} disabled />);
  expect(screen.getByRole("group", { name: "Roles" })).toBeDisabled();
  expect(screen.getByText("Necesitas el permiso identity.roles.view para consultar el catálogo y asignar roles.")).toBeVisible();
  expect(screen.getByRole("checkbox", { name: "ADMINISTRADOR" })).toHaveAttribute("aria-disabled", "true");
});

it("searches role names without losing selected catalog entries and deduplicates cards", () => {
 render(<UserRoleChecklist {...props} catalog={[props.catalog[0], props.catalog[0]]} selected={["ADMIN"]} search="missing" />);
 expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
 expect(screen.queryByText(/Roles fuera del catálogo/)).not.toBeInTheDocument();
});
it("shows a role description and one card per code", () => {
 render(<UserRoleChecklist {...props} catalog={[props.catalog[0], { ...props.catalog[0], descripcion: "Acceso de administración" }]} />);
 expect(screen.getAllByRole("checkbox")).toHaveLength(1);
 expect(screen.getByText("Acceso de administración")).toBeVisible();
});
