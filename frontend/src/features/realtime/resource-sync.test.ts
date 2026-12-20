import { expect, it } from "vitest";
import { affectedResources } from "./resource-sync";
it.each([
  ["return.created", {}, ["devoluciones"]],
  ["notification.created", {}, []],
  ["radicador.changed", {}, ["radicador:ADMISION", "radicador:TRANSACCION"]],
  ["radicador.changed", { tipo_registro: null }, ["radicador:ADMISION", "radicador:TRANSACCION"]],
  ["radicador.changed", { tipo_registro: "ADMISION" }, ["radicador:ADMISION"]],
  ["support.delivered", { tipo_registro: "TRANSACCION" }, ["radicador:TRANSACCION"]],
  ["support.delivered", {}, []],
  ["radicador.changed", null, []],
  ["radicador.changed", [], []],
  ["radicador.changed", { tipo_registro: "other" }, []],
  ["catalog.changed", { catalogo: "estados-gestion" }, ["catalogo:estados-gestion", "radicador:ADMISION", "radicador:TRANSACCION"]],
  ["catalog.changed", { catalogo: "empresas" }, ["catalogo:empresas"]],
  ["catalog.changed", { catalogo: 4 }, []],
  ["resync", null, ["devoluciones", "catalogo:empresas"]],
] as const)("maps %s %j", (type, data, expected) => {
  expect([...affectedResources({ type, data }, ["devoluciones", "catalogo:empresas"])]).toEqual(expected);
});
