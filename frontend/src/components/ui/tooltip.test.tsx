// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, it, expect } from "vitest";
import { Tooltip, TooltipProvider, TooltipTrigger, TooltipContent } from "./tooltip";
afterEach(cleanup);
it("shows contextual text on keyboard focus while retaining an accessible name", async () => {
 render(<TooltipProvider delay={0}><Tooltip><TooltipTrigger aria-label="Editar usuario">✎</TooltipTrigger><TooltipContent>Editar</TooltipContent></Tooltip></TooltipProvider>);
 await userEvent.tab(); expect(screen.getByRole("button", { name: "Editar usuario" })).toHaveFocus(); expect(await screen.findByRole("tooltip")).toHaveTextContent("Editar");
});
