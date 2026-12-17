import { expect, it } from "vitest";
import { buildPermissionRows } from "./user-access-permission-model";
const roles = [{ codigo: "A", nombre: "Admin", estado: "activo" as const, permisos: ["users.read"] }, { codigo: "B", nombre: "Consulta", estado: "activo" as const, permisos: ["users.read"] }, { codigo: "C", nombre: "Inactivo", estado: "inactivo" as const, permisos: ["users.write"] }];
const catalog = ["read", "write"].map(name => ({ id: name, codigo: `users.${name}`, nombre: name, modulo: "", descripcion: null }));
it("unions active selected roles with unique rows and named origins", () => {
 expect(buildPermissionRows(["A", "B", "C"], roles, catalog, [])).toEqual([
 { nombre: "read", codigo: "users.read", modulo: "users", origen: "Rol: Admin, Consulta", estado: "permitido", inherited: true },
 { nombre: "write", codigo: "users.write", modulo: "users", origen: "Rol: Sin rol", estado: "denegado", inherited: false },
 ]);
});
it("revocation wins over inheritance and grants; grants identify their origin", () => {
 const rows = buildPermissionRows(["A"], roles, catalog, [{ permiso: "users.read", tipo: "otorgado" }, { permiso: "users.read", tipo: "revocado" }, { permiso: "users.write", tipo: "otorgado" }]);
 expect(rows[0]).toMatchObject({ estado: "denegado", origen: "Excepción: revocado", exception: "revocado", inherited: true });
 expect(rows[1]).toMatchObject({ estado: "permitido", origen: "Excepción: otorgado", exception: "otorgado", inherited: false });
});
