// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { StateSelect } from "./state-select";

afterEach(cleanup);

describe("StateSelect", () => {
  it("takes its height from the shared SelectTrigger standard, like the table page-size selector", () => {
    render(<StateSelect id="s" label="Estado de origen" value="" options={[]} onChange={() => undefined} />);
    const trigger = screen.getByRole("combobox", { name: "Estado de origen" });
    // Default size = h-(--control-height); a hardcoded height here would drift from the page-size selector.
    expect(trigger).toHaveAttribute("data-size", "default");
    expect(trigger.className).not.toMatch(/(^|\s)h-\d/);
  });
});
