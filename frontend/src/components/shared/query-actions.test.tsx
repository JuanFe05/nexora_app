// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ClearButton, ConsultButton } from "./query-actions";

afterEach(cleanup);

it("Consultar y Limpiar miden lo mismo que Input, Select y DateField (h-11)", () => {
  render(<><ConsultButton /><ClearButton onClear={vi.fn()} /></>);
  for (const name of ["Consultar", "Limpiar"]) expect(screen.getByRole("button", { name })).toHaveClass("h-(--control-height)", "rounded-[10px]");
  expect(screen.getByRole("button", { name: "Limpiar" })).toHaveClass("border-gray-300");
});
