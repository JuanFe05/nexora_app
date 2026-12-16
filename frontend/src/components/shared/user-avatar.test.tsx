// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { UserAvatar } from "./user-avatar";

afterEach(cleanup);

it("muestra la fotografía cuando existe y vuelve a las iniciales si no carga", () => {
  const { container } = render(<UserAvatar firstName="Ana" lastName="García" src="/foto.png" />);
  const img = container.querySelector("img")!;
  expect(img).toHaveAttribute("src", "/foto.png");
  fireEvent.error(img);
  expect(container.querySelector("img")).toBeNull();
  expect(container.querySelector('[data-slot="user-avatar"]')).toHaveTextContent("AG");
});

it("sin fotografía muestra las iniciales en un avatar circular", () => {
  const { container } = render(<UserAvatar firstName="Ana" lastName="García" />);
  expect(container.querySelector("img")).toBeNull();
  expect(container.querySelector('[data-slot="user-avatar"]')).toHaveClass("rounded-full");
});
