// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Pencil, Trash2 } from "lucide-react";
import { afterEach, expect, it } from "vitest";
import { UserActionButton, USER_ACTION_INTERACTION_CLASSES } from "./user-action-button";

afterEach(cleanup);

it("shares the exact same interaction classes between default and danger actions", () => {
  render(<>
    <UserActionButton label="Editar ana" tooltip="Editar usuario" onClick={() => undefined}><Pencil aria-hidden="true" /></UserActionButton>
    <UserActionButton label="Eliminar ana" tooltip="Eliminar usuario" tone="danger" onClick={() => undefined}><Trash2 aria-hidden="true" /></UserActionButton>
  </>);
  for (const name of ["Editar ana", "Eliminar ana"]) {
    const button = screen.getByRole("button", { name });
    for (const token of USER_ACTION_INTERACTION_CLASSES.split(" ")) expect(button).toHaveClass(token);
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
