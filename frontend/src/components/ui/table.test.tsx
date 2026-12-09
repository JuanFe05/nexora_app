// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "./table";

it("applies the single NEXORA table standard to headers, row headers and cells", () => {
  render(<Table aria-label="demo"><TableHeader><TableRow><TableCell isHeader>Nombre</TableCell></TableRow></TableHeader>
    <TableBody><TableRow><TableCell rowHeader>Fila</TableCell><TableCell className="text-end">1</TableCell></TableRow></TableBody></Table>);
  expect(screen.getByRole("columnheader", { name: "Nombre" })).toHaveClass("h-11", "px-5", "py-3", "text-xs", "font-medium");
  expect(screen.getByRole("rowheader", { name: "Fila" })).toHaveClass("h-12", "text-sm", "font-medium");
  expect(screen.getByRole("cell", { name: "1" })).toHaveClass("h-12", "px-5", "py-3", "text-sm", "text-end");
});
