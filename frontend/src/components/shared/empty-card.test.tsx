// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { EmptyCard } from "./empty-card";

afterEach(cleanup);

describe("EmptyCard", () => {
  it("muestra el título como encabezado, la descripción y un icono decorativo dentro de una tarjeta", () => {
    const { container } = render(<EmptyCard title="Resultados" description="Selecciona un período y presiona Consultar." />);
    expect(screen.getByRole("heading", { name: "Resultados" })).toBeVisible();
    expect(screen.getByText("Selecciona un período y presiona Consultar.")).toBeVisible();
    expect(container.querySelector("[data-slot=card] svg")).toHaveAttribute("aria-hidden", "true");
  });

  it("omite la descripción cuando no se indica", () => {
    const { container } = render(<EmptyCard title="No hay registros" />);
    expect(screen.getByRole("heading", { name: "No hay registros" })).toBeVisible();
    expect(container.querySelector("p")).toBeNull();
  });
});
