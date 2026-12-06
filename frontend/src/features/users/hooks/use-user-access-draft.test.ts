import { describe, expect, it } from "vitest";
import { computeEffectivePermissions } from "./use-user-access-draft";
const roles = [{ codigo: "A", nombre: "Administrador", permisos: ["read", "write"] }, { codigo: "B", nombre: "Consulta", permisos: ["read"] }];
describe("permisos efectivos del borrador", () => {
 it("une roles y otorgados sin duplicar", () => {
 expect(computeEffectivePermissions(["A", "B"], roles, [{ permiso: "extra", tipo: "otorgado" }, { permiso: "read", tipo: "otorgado" }]).map(p => p.codigo)).toEqual(["extra", "read", "write"]);
 });
 it("revocación gana incluso frente a rol y otorgamiento", () => {
 expect(computeEffectivePermissions(["A"], roles, [{ permiso: "read", tipo: "otorgado" }, { permiso: "read", tipo: "revocado" }])).toEqual([{ codigo: "read", permitido: false, origen: "Excepción individual" }, { codigo: "write", permitido: true, origen: "Rol Administrador" }]);
 });
 it("sin selección no hereda permisos", () => { expect(computeEffectivePermissions([], roles, [])).toEqual([]); });
});
