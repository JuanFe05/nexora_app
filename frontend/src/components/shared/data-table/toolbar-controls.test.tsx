// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ToastProvider } from "../toast/toast-provider";
import { ColumnVisibilityMenu } from "./column-visibility-menu";
import { ExportMenu } from "./export-menu";

afterEach(cleanup);

/** Same standard as the page-size Select (h-(--control-height)), so every table toolbar lines up. */
it("Columnas visibles and Exportar use the shared control height of the page-size selector", () => {
  render(
    <ToastProvider>
      <ColumnVisibilityMenu columns={[{ id: "a", label: "A" }]} value={["a"]} onChange={() => undefined} />
      <ExportMenu columns={[{ id: "a", type: "text" }]} visibleIds={["a"]} exportFile={async () => undefined} />
    </ToastProvider>,
  );
  for (const name of ["Columnas visibles", "Exportar"]) {
    const button = screen.getByRole("button", { name });
    expect(button).toHaveClass("h-(--control-height)");
    expect(button.className).not.toMatch(/(^|\s)h-(10|11|9|8|12)(\s|$)/);
  }
});
