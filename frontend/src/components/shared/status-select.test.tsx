// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StatusSelect, statusFromActive } from "./status-select";

afterEach(cleanup);

describe("StatusSelect", () => {
  it("shows the selected label and emits backend values", async () => {
    const onValueChange = vi.fn();
    render(<StatusSelect id="s" value="activo" onValueChange={onValueChange} />);
    const trigger = screen.getByRole("combobox", { name: "Estado" });
    expect(trigger).toHaveTextContent("Activo");
    await userEvent.click(trigger);
    expect(screen.getAllByRole("option").map(o => o.textContent)).toEqual(["Activo", "Inactivo"]);
    await userEvent.click(screen.getByRole("option", { name: "Inactivo" }));
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith("inactivo");
  });

  it("does not open when disabled", async () => {
    render(<StatusSelect value="inactivo" disabled onValueChange={() => {}} />);
    await userEvent.click(screen.getByRole("combobox", { name: "Estado" }));
    expect(screen.queryByRole("option")).not.toBeInTheDocument();
  });

  it("maps the boolean flag", () => {
    expect([statusFromActive(true), statusFromActive(false), statusFromActive(null)]).toEqual(["activo", "inactivo", "activo"]);
  });
});
