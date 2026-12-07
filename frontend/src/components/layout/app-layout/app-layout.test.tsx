// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import AppLayout from "./index";
import { useViewportFill } from "./viewport-fill";

vi.mock("@/components/layout/app-layout/header", () => ({ default: () => <header>Cabecera</header> }));
vi.mock("@/components/layout/app-layout/sidebar", () => ({ default: () => <aside>Menú</aside> }));

beforeAll(() => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as typeof window.matchMedia;
});
afterEach(cleanup);

function FillPage() {
  useViewportFill();
  return <h1>Ajustada</h1>;
}

function mount(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<AppLayout />}>
          <Route path="/normal" element={<h1>Normal</h1>} />
          <Route path="/fija" element={<FillPage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

it("fixes the dashboard to the window and makes the content area the only scroll container", () => {
  mount("/normal");
  const content = document.querySelector('[data-slot="app-content"]')!;
  expect(document.querySelector('[data-slot="sidebar-wrapper"]')).toHaveClass("h-dvh", "overflow-hidden");
  expect(document.querySelector('[data-slot="sidebar-inset"]')).toHaveClass("h-dvh", "overflow-hidden");
  expect(content).toHaveClass("min-h-0", "flex-1", "overflow-x-hidden", "overflow-y-auto");
  expect(content.firstElementChild).not.toHaveClass("h-full");
  expect(document.querySelector("header")).toBeInTheDocument();
  expect(document.querySelector("aside")).toBeInTheDocument();
});

it("gives a page that asks for it exactly the available height, with a minimum for tiny windows", () => {
  mount("/fija");
  const wrapper = document.querySelector('[data-slot="app-content"]')!.firstElementChild!;
  expect(wrapper).toHaveClass("h-full", "flex", "flex-col", "min-h-136");
});

it("releases the fixed height when navigating to a normal page", async () => {
  const { unmount } = mount("/fija");
  unmount();
  mount("/normal");
  expect(document.querySelector('[data-slot="app-content"]')!.firstElementChild).not.toHaveClass("h-full");
});
