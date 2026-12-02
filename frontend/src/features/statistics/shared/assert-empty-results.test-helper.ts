import { screen, within } from "@testing-library/react";
import { expect } from "vitest";

function assertResultsShell(tableName: string, exportName: string | RegExp, exportEnabled: boolean) {
  expect(screen.getByRole("heading", { name: "Resultados" })).toBeVisible();
  const table = screen.getByRole("table", { name: tableName });
  expect(table).toBeVisible();
  expect(table.parentElement).toHaveClass("overflow-x-auto");
  expect(within(table).getAllByRole("columnheader").length).toBeGreaterThan(1);
  expect(within(table).getByRole("cell")).toBeVisible();
  const results = within(table.closest("section")!);
  expect(results.getByRole("combobox", { name: "Registros por página" })).toBeVisible();
  expect(results.getByRole("button", { name: "Columnas visibles" })).toBeEnabled();
  const exportButton = expect(results.getByRole("button", { name: exportName }));
  if (exportEnabled) exportButton.toBeEnabled();
  else exportButton.toBeDisabled();
  expect(results.getByRole("status")).toHaveTextContent("Mostrando 0 a 0 de 0 registros");
  const pagination = within(results.getByRole("navigation", { name: "Paginación" }));
  expect(pagination.getByRole("button", { name: "Página anterior" })).toBeDisabled();
  expect(pagination.getByRole("button", { name: "Página siguiente" })).toBeDisabled();
  return { table, results };
}

export function assertEmptyResults(tableName: string, exportName: string | RegExp = "Exportar", exportEnabled = false) {
  const { results } = assertResultsShell(tableName, exportName, exportEnabled);
  expect(results.queryByText("Consultando registros…")).not.toBeInTheDocument();
  expect(results.queryByText("Cargando registros…")).not.toBeInTheDocument();
}

export function assertLoadingResults(tableName: string, exportName = "Exportar") {
  const { table, results } = assertResultsShell(tableName, exportName, false);
  expect(table).toHaveAttribute("aria-busy", "true");
  expect(results.getByText("Consultando registros…", { exact: true })).toBeVisible();
  expect(within(table).queryByText("Consultando registros…", { exact: true })).not.toBeInTheDocument();
  expect(within(table).getByText("Cargando registros…", { exact: true })).toBeVisible();
}
