import { expect, it } from "vitest";
import { billingCatalogs } from "./resources";

const fields = (slug: string) => billingCatalogs.find((catalog) => catalog.slug === slug)!.fields;

it("places origin and management status right after the admission number", () => {
  expect(fields("admisiones").slice(0, 4)).toEqual(["numero_admision", "estado_origen", "estado_gestion", "fecha_admision"]);
});

it("places origin and management status right after the transaction number", () => {
  expect(fields("transacciones").slice(0, 4)).toEqual(["numero_transaccion", "estado_origen", "estado_gestion", "fecha_transaccion"]);
});
