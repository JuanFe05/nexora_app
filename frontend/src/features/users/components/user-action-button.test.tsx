// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Pencil, ShieldCheck, KeyRound, Trash2 } from "lucide-react";
import { afterEach, expect, it } from "vitest";
import { UserActionButton, USER_ACTION_INTERACTION_CLASSES } from "./user-action-button";

afterEach(cleanup);

it("shares the exact same interaction classes between default and danger actions", () => {
  render(<>
    <UserActionButton label="Editar ana" tooltip="Editar usuario" onClick={() => undefined}><Pencil aria-hidden="true" /></UserActionButton>
    <UserActionButton label="Accesos ana" tooltip="Gestionar accesos" onClick={() => undefined}><ShieldCheck /></UserActionButton>
    <UserActionButton label="Clave ana" tooltip="Restablecer contraseña" onClick={() => undefined}><KeyRound /></UserActionButton>
    <UserActionButton label="Eliminar ana" tooltip="Eliminar usuario" tone="danger" onClick={() => undefined}><Trash2 aria-hidden="true" /></UserActionButton>
  </>);
  for (const name of ["Editar ana", "Accesos ana", "Clave ana", "Eliminar ana"]) {
    const button = screen.getByRole("button", { name });
    for (const token of USER_ACTION_INTERACTION_CLASSES.split(" ")) expect(button).toHaveClass(token);
  }
  const structural = (button: HTMLElement) => button.className.split(" ").filter(token => !/(?:text-|bg-|border-)(?:gray|brand|error|red|white)/.test(token)).sort();
  const buttons = screen.getAllByRole("button");
  for (const button of buttons) {
    expect(button).toHaveClass("size-10", "rounded-lg", "border", "border-gray-200", "bg-gray-50", "dark:border-gray-800", "dark:bg-white/[0.03]");
    expect(button).not.toHaveClass("border-none");
    expect(structural(button)).toEqual(structural(buttons[0]));
  }
  expect(USER_ACTION_INTERACTION_CLASSES).toContain("transition-all duration-200 ease-in-out");
  expect(USER_ACTION_INTERACTION_CLASSES).toContain("hover:scale-105");
});

it("keeps its own click logic and shows the tooltip on keyboard focus", async () => {
  let clicks = 0;
  render(<UserActionButton label="Editar ana" tooltip="Editar usuario" onClick={() => { clicks += 1; }}><Pencil aria-hidden="true" /></UserActionButton>);
  await userEvent.tab();
  expect(await screen.findByRole("tooltip")).toHaveTextContent("Editar usuario");
  await userEvent.keyboard("{Enter}");
  expect(clicks).toBe(1);
});
