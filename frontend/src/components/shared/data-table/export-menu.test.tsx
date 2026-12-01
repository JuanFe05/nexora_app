// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { ExportError, type ExportColumn } from "@/lib/table-export";
import { ToastProvider } from "../toast/toast-provider";
import { ExportMenu } from "./export-menu";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
const columns: ExportColumn[] = [
  { id: "a", type: "text" },
  { id: "b", type: "text" },
  { id: "c", type: "number" },
];

async function choose(scope: RegExp, format: string) {
  const user = userEvent.setup({ pointerEventsCheck: 0 });
  await user.click(screen.getByRole("button", { name: "Exportar" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: scope }));
  fireEvent.click(await screen.findByRole("menuitem", { name: format }));
}

it("preserves the default label when no custom label is supplied", () => {
  const { rerender } = render(<ExportMenu columns={columns} visibleIds={["a"]} exportFile={vi.fn()} />);
  expect(screen.getByRole("button", { name: "Exportar" })).toBeEnabled();
  rerender(<ExportMenu label="Exportar datos unidos" columns={columns} visibleIds={["a"]} exportFile={vi.fn()} />);
  expect(screen.getByRole("button", { name: "Exportar datos unidos" })).toBeEnabled();
});

it("offers exactly one format per operation and exports the chosen columns in it", async () => {
  const exportFile = vi.fn().mockResolvedValue(undefined);
  render(<ExportMenu columns={columns} visibleIds={["c", "a"]} exportFile={exportFile} />);
  const user = userEvent.setup({ pointerEventsCheck: 0 });
  await user.click(screen.getByRole("button", { name: "Exportar" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: /Columnas visibles \(2\)/ }));
  expect((await screen.findAllByRole("menuitem")).map((item) => item.textContent?.trim())).toEqual([
    "CSV",
    "Excel (.xlsx)",
  ]);
  expect(screen.queryByRole("menuitem", { name: /CSV y Excel/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("menuitem", { name: "CSV" }));
  await waitFor(() => expect(exportFile).toHaveBeenCalledTimes(1));
  expect(exportFile).toHaveBeenCalledWith([columns[0], columns[2]], "csv", expect.any(AbortSignal));
  await choose(/Todas las columnas \(3\)/, "Excel (.xlsx)");
  await waitFor(() => expect(exportFile).toHaveBeenCalledTimes(2));
  expect(exportFile).toHaveBeenLastCalledWith(columns, "xlsx", expect.any(AbortSignal));
});

it("offers opt-in TXT without changing the default formats", async () => {
  const exportFile = vi.fn().mockResolvedValue(undefined);
  render(<ExportMenu columns={columns} visibleIds={["b", "a"]} exportFile={exportFile}
    formats={[{ format: "csv", label: "CSV" }, { format: "xlsx", label: "Excel (.xlsx)" }, { format: "txt", label: "Texto (.txt)" }]} />);
  await choose(/Columnas visibles/, "Texto (.txt)");
  await waitFor(() => expect(exportFile).toHaveBeenCalledWith([columns[0], columns[1]], "txt", expect.any(AbortSignal)));
});

it("shows safe errors, keeps the button usable and supports being disabled", async () => {
  const exportFile = vi
    .fn()
    .mockRejectedValueOnce(new ExportError("Demasiados registros."))
    .mockRejectedValueOnce(new Error("internal detail"));
  const { rerender } = render(
    <ToastProvider><ExportMenu columns={columns} visibleIds={["a"]} exportFile={exportFile} /></ToastProvider>,
  );
  const alerts = () => within(screen.getByRole("region", { name: "Notificaciones" }));
  await choose(/Todas las columnas/, "CSV");
  expect(await alerts().findByText("Demasiados registros.")).toBeInTheDocument();
  await choose(/Todas las columnas/, "CSV");
  expect(await alerts().findByText("No se pudo exportar la información. Intenta de nuevo.")).toBeInTheDocument();
  expect(screen.queryByText(/internal detail/)).not.toBeInTheDocument();
  rerender(
    <ToastProvider><ExportMenu columns={columns} visibleIds={["a"]} exportFile={exportFile} disabled /></ToastProvider>,
  );
  expect(screen.getByRole("button", { name: "Exportar" })).toBeDisabled();
});
