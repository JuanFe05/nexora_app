// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ManagementStatusBadge, SourceStatusBadge } from "./status-badges";

afterEach(cleanup);

it("renders management and source status as light-background badges", () => {
  render(<><ManagementStatusBadge value="Pendiente" /><ManagementStatusBadge value="Entregado" /><SourceStatusBadge value="ABIERTO" /></>);
  expect(screen.getByText("Pendiente")).toHaveAttribute("data-variant", "warning");
  expect(screen.getByText("Pendiente").className).toMatch(/bg-amber-50.*dark:bg-amber-500\/15/);
  expect(screen.getByText("Entregado")).toHaveAttribute("data-variant", "success");
  expect(screen.getByText("ABIERTO")).toHaveAttribute("data-variant", "info");
});
