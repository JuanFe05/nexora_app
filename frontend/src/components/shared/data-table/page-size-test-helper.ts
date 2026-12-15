import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect } from "vitest";

/** Picks a page size through the shared Select, exactly as a user does. Use real timers. */
export async function choosePageSize(size: number) {
  const user = userEvent.setup();
  const trigger = screen.getByRole("combobox", { name: "Registros por página", hidden: true });
  await user.click(trigger);
  await user.click(await screen.findByRole("option", { name: `${size} registros` }));
  await waitFor(() => expect(trigger).toHaveAttribute("aria-expanded", "false"));
}
