// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { Dialog, DialogBody, DialogContent, DialogTitle } from "./dialog";
import { ReturnDialogShell } from "@/features/billing/components/returns/return-dialog-shell";

afterEach(cleanup);

test("every dialog is sized by its content, limited by the viewport, and scrolls", () => {
  render(<Dialog open><DialogContent><DialogTitle>T</DialogTitle><DialogBody data-testid="body">x</DialogBody></DialogContent></Dialog>);
  expect(screen.getByRole("dialog")).toHaveClass("flex", "flex-col", "h-auto", "max-h-[calc(100dvh-2rem)]", "overflow-y-auto");
  expect(screen.getByTestId("body")).toHaveClass("min-h-0", "overflow-y-auto");
});

test("wide return dialogs have no fixed height", () => {
  render(<ReturnDialogShell open wide onOpenChange={() => {}} title="T" description="D" footer={null}>x</ReturnDialogShell>);
  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveClass("h-auto", "max-h-[calc(100dvh-2rem)]");
  expect(dialog.className).not.toMatch(/(^|\s)h-\[/);
});
