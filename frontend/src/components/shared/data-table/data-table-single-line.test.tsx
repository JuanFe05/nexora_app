// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { DataTable, type DataTableProps } from "./data-table";

afterEach(cleanup);
type Row = { id: string; name: string };
const LONG = "Paciente con un nombre muy largo que no debe partirse en varias líneas de la tabla";

function props(overrides: Partial<DataTableProps<Row>> = {}): DataTableProps<Row> {
  return {
    title: "Devoluciones", description: "Pruebas",
    columns: [{ id: "name", header: "Paciente", cell: (row) => row.name }],
    rows: [{ id: "1", name: LONG }], getRowId: (row) => row.id,
    loading: false, total: 1, page: 1, onPageChange: () => {},
    ...overrides,
  } as DataTableProps<Row>;
}

it("keeps each cell on one line, truncates long text and exposes the full text as tooltip", () => {
  render(<DataTable {...props({ singleLine: true })} />);
  const text = screen.getByText(LONG);
  expect(text.closest("td")).toHaveClass("whitespace-nowrap");
  expect(text).toHaveClass("truncate");
  expect(text).toHaveAttribute("title", LONG);
});

it("keeps the default table unchanged when singleLine is not requested", () => {
  render(<DataTable {...props()} />);
  const text = screen.getByText(LONG);
  expect(text).not.toHaveClass("truncate");
  expect(text).not.toHaveAttribute("title");
});
