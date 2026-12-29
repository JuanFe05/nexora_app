import { expect, it } from "vitest";
import { patchDocument, patchTables } from "./reconciliation";
import type { ReconciliationDetail, ProcessedFile } from "./types";

it("patches only updated paths, preserves originals and is idempotent", () => {
  const original = { numFactura: "01", extra: { keep: true }, usuarios: [{ servicios: { consultas: Array.from({ length: 4 }, () => ({ codPrestador: "old", CUPS_ID_DIA_MES: "untouched", other: 1 })), medicamentos: [{ codPrestador: "keep" }] } }] };
  const snapshot = JSON.stringify(original);
  const details = ["actualizado", "ambiguo", "sin_coincidencia", "sede_no_configurada"].map((estado, fila) => ({ regimen: "subsidiado", tipo: "consultas", usuario_indice: 0, servicio_indice: fila, fila, estado, cod_prestador_nuevo: estado === "actualizado" ? "new" : null })) as ReconciliationDetail[];
  const expected = JSON.parse(snapshot);
  expected.usuarios[0].servicios.consultas.forEach((c: { codPrestador: string }, i: number) => { c.codPrestador = i === 0 ? "new" : ""; });
  expect(patchDocument(original, "subsidiado", details)).toEqual(expected);
  expect(patchDocument(original, "subsidiado", details)).toEqual(expected);
  expect(JSON.stringify(original)).toBe(snapshot);
  const table = { columns: [{ id: "other", label: "other", type: "text" as const }], rows: [{ other: 1 }] };
  const file = { regimen: "subsidiado", nombre: "a.json", tamano: 1, num_factura: "01", num_documento_id_obligado: "900", total_usuarios: 1, tablas: { consultas: table, procedimientos: table, usuarios: table, transaccion: table } } as ProcessedFile;
  const patched = patchTables({ subsidiado: file }, details);
  expect(patched.subsidiado?.tablas.consultas.rows[0]).toEqual({ other: 1, codPrestador: "new" });
  expect(file.tablas.consultas.rows[0]).toEqual({ other: 1 });
  expect(patched.subsidiado?.tablas.consultas.columns.map(c => c.id)).toEqual(["other", "codPrestador"]);
  const procedureDetail = { ...details[0], tipo: "procedimientos" as const };
  const procedureOriginal = { usuarios: [{ servicios: { procedimientos: [{ codPrestador: "old", preserved: "01" }] } }] };
  expect(patchDocument(procedureOriginal, "subsidiado", [procedureDetail])).toEqual({ usuarios: [{ servicios: { procedimientos: [{ codPrestador: "new", preserved: "01" }] } }] });
  expect(patchTables({ subsidiado: file }, [procedureDetail]).subsidiado?.tablas.procedimientos.rows[0]).toEqual({ other: 1, codPrestador: "new" });
  expect(patchDocument(procedureOriginal, "contributivo", [procedureDetail])).toEqual(procedureOriginal);
});
