import { describe, expect, it } from "vitest";
import { billingCatalogs } from "./resources";
import { catalogColumnClass } from "./catalog-layout";

describe("catalogColumnClass", () => {
  it("never wraps and gives every catalog column a minimum width", () => {
    const fields = new Set<string>(["fecha_sincronizacion", ...billingCatalogs.flatMap(catalog => catalog.fields)]);
    for (const field of fields) {
      const classes = catalogColumnClass(field).split(" ");
      expect(classes, field).toContain("whitespace-nowrap");
      expect(classes.some(name => name.startsWith("min-w-")), field).toBe(true);
    }
  });
  it("keeps the alignment of numeric columns", () => {
    expect(catalogColumnClass("valor_total", "text-right tabular-nums")).toContain("text-right");
  });
});

it("lists the billing catalogs in the agreed order with Estados de gestión before Estados de devoluciones", () => {
  expect(billingCatalogs.map(catalog => catalog.title).slice(0, 10)).toEqual([
    "Radicador Admisiones", "Radicador Transacciones", "Empresas", "Pacientes", "Tipos de empresas", "Tipos de documentos",
    "Sexos", "Estados de origen", "Estados de gestión", "Estados de devoluciones",
  ]);
});
