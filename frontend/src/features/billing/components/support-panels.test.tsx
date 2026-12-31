// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SupportSummary } from "./support-summary";
import { SupportUploadPanel } from "./support-upload-panel";

afterEach(cleanup);

it("shows the upload area as one informative panel with a single heading", () => {
  render(<SupportUploadPanel limit={1024 * 1024} slots={[]} items={[]} onAdd={vi.fn()} onRemove={vi.fn()} onSubmit={vi.fn()} submitLabel="Enviar soportes" />);
  const panel = screen.getByRole("region", { name: "Carga de soportes" });
  expect(within(panel).getAllByRole("heading")).toHaveLength(1);
  expect(within(panel).getByText(/Formato aceptado: PDF, máximo/)).toBeVisible();
  expect(within(panel).getByRole("button", { name: "Enviar soportes" })).toBeDisabled();
});

it("shows the summary as an informative panel keeping both lists and empty states", () => {
  render(<SupportSummary selected={[]} stored={[]} canDelete={false} onView={vi.fn()} onDelete={vi.fn()} onRemove={vi.fn()} />);
  const panel = screen.getByRole("region", { name: "Resumen de soportes" });
  expect(within(panel).getByRole("heading", { level: 3, name: "Soportes seleccionados y cargados" })).toBeVisible();
  expect(within(panel).getByRole("region", { name: "Seleccionados en el navegador (0)" })).toHaveTextContent("No hay archivos seleccionados.");
  expect(within(panel).getByRole("region", { name: "Almacenados (0)" })).toHaveTextContent("Aún no hay soportes almacenados.");
});
