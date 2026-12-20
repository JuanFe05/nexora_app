// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import AuthBrand from "./auth-brand";

afterEach(cleanup);

it.each([false, true])("the brand name is informative text, not a link (compact=%s)", (compact) => {
  const { container } = render(<AuthBrand compact={compact} />);
  const name = screen.getByText(/nexora/i, { selector: "p" });
  expect(name.closest("a")).toBeNull();
  expect(container.querySelector("a[href]")).toBeNull();
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
});
