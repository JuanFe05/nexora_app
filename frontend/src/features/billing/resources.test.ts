// @vitest-environment jsdom
import { isValidElement } from "react";
import { matchRoutes } from "react-router";
import { expect, it } from "vitest";
import { navigation } from "@/config/navigation";
import { PERMISSIONS } from "@/features/auth/permissions";
import { routes } from "@/routes";
import { billingCatalogs, billingReturns } from "./resources";

const fields = (slug: string) => billingCatalogs.find((catalog) => catalog.slug === slug)!.fields;

it.each([
  PERMISSIONS.facturacionDevolucionesCrear,
  PERMISSIONS.facturacionDevolucionesCorregir,
  PERMISSIONS.facturacionDevolucionesPreauditar,
  PERMISSIONS.facturacionDevolucionesGestionar,
])("admits %s alone through the returns menu and URL gate", permission => {
  const entry = navigation.flatMap(section => section.groups ?? []).flatMap(group => group.items).find(item => item.path === billingReturns.path)!;
  expect(entry.anyPermission).toContain(permission);
  const matches = matchRoutes(routes, billingReturns.path)!;
  const gate = matches.at(-2)!.route.element;
  expect(isValidElement<{ permissions: readonly string[] }>(gate)).toBe(true);
  if (!isValidElement<{ permissions: readonly string[] }>(gate)) throw new Error("Missing returns permission gate");
  expect(gate.props.permissions).toContain(permission);
});

it("places origin and management status right after the admission number", () => {
  expect(fields("admisiones").slice(0, 4)).toEqual(["numero_admision", "estado_origen", "estado_gestion", "fecha_admision"]);
});

it("places origin and management status right after the transaction number", () => {
  expect(fields("transacciones").slice(0, 4)).toEqual(["numero_transaccion", "estado_origen", "estado_gestion", "fecha_transaccion"]);
});
