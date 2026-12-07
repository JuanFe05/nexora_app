// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Pencil } from "lucide-react";
import { afterEach, expect, it, vi } from "vitest";
import { ActionIconButton, ACTION_ICON_INTERACTION_CLASSES } from "./action-icon-button";

afterEach(cleanup);
it("shares structure across all tones with only color differences and no permanent container", () => {
  render(<>{(["default", "security", "danger", "success"] as const).map(tone => <ActionIconButton key={tone} label={tone} tooltip={tone} tone={tone} icon={Pencil} />)}</>);
  const structure = (button: HTMLElement) => button.className.split(" ").filter(token => !/(?:^|:)(?:text|bg)-/.test(token)).sort();
  const buttons = screen.getAllByRole("button");
  for (const button of buttons) {
    for (const token of ACTION_ICON_INTERACTION_CLASSES.split(" ")) expect(button).toHaveClass(token);
    expect(button).toHaveAttribute("aria-label");
    expect(button).toHaveClass("size-9", "rounded-lg", "transition-all", "duration-200", "ease-in-out", "hover:scale-105");
    expect(button.className.split(" ").filter(token => /^(?:dark:)?(?:border(?:-|$)|bg-)/.test(token))).toEqual([]);
    expect(structure(button)).toEqual(structure(buttons[0]));
    expect(button.querySelector("svg")).toHaveClass("size-5");
    expect(button.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  }
  expect(buttons[2]).toHaveClass("text-red-500", "dark:text-red-400");
  expect(buttons[3]).toHaveClass("text-green-500", "dark:text-green-400");
});
it("shows tooltip on keyboard focus and preserves click behavior", async () => {
  const click = vi.fn();
  render(<ActionIconButton label="Editar ana" tooltip="Editar usuario" icon={Pencil} onClick={click} />);
  await userEvent.tab();
  expect(await screen.findByRole("tooltip")).toHaveTextContent("Editar usuario");
  await userEvent.keyboard("{Enter}");
  expect(click).toHaveBeenCalledTimes(1);
});
it("disabled actions cannot fire clicks; children and button props are supported", async () => {
  const click = vi.fn();
  render(<ActionIconButton label="Eliminar ana" tooltip="Eliminar usuario" disabled onClick={click} data-testid="action"><Pencil /></ActionIconButton>);
  const button = screen.getByRole("button", { name: "Eliminar ana" });
  expect(button).toBeDisabled();
  expect(button).toHaveAttribute("data-testid", "action");
  await userEvent.click(button);
  expect(click).not.toHaveBeenCalled();
});
