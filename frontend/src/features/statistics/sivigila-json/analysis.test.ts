import { describe, expect, it } from "vitest";
import { summarizeBySite, withTotal } from "./analysis";
import type { ReconciliationDetail } from "./types";

const detail = (overrides: Partial<ReconciliationDetail>): ReconciliationDetail => ({
  regimen: "subsidiado", archivo: "a.json", usuario_indice: 0, tipo: "consultas", servicio_indice: 0, fila: 0,
  cups_id_dia_mes: "", cups: "", documento: "", dia: "", mes: "", estado: "actualizado", sede: "FLORIDA",
  cod_prestador_anterior: null, cod_prestador_nuevo: null, ...overrides,
});

const details: ReconciliationDetail[] = [
  detail({ usuario_indice: 0, tipo: "consultas" }),
  detail({ usuario_indice: 1, tipo: "consultas" }),
  detail({ usuario_indice: 0, tipo: "procedimientos" }),
  detail({ regimen: "contributivo", archivo: "b.json", sede: "MIRANDA", usuario_indice: 0, tipo: "consultas" }),
  detail({ archivo: "c.json", sede: null, usuario_indice: 0, tipo: "procedimientos" }),
];

describe("summarizeBySite", () => {
  it("groups services by sede with users, transactions, regimens and totals", () => {
    const rows = summarizeBySite(details);
    expect(rows.find(r => r.sede === "FLORIDA")).toEqual({
      sede: "FLORIDA", transacciones: 1, usuarios: 2, consultas: 2, procedimientos: 1,
      contributivo: 0, subsidiado: 3, total: 3,
    });
    expect(rows.find(r => r.sede === "MIRANDA")).toEqual({
      sede: "MIRANDA", transacciones: 1, usuarios: 1, consultas: 1, procedimientos: 0,
      contributivo: 1, subsidiado: 0, total: 1,
    });
  });

  it("labels details without sede as Sin sede", () => {
    expect(summarizeBySite(details).find(r => r.sede === "Sin sede")?.procedimientos).toBe(1);
  });
});

describe("withTotal", () => {
  it("appends a Total general row with the sum of every column", () => {
    const rows = withTotal(summarizeBySite(details));
    expect(rows.at(-1)).toEqual({
      sede: "Total general", transacciones: 3, usuarios: 4, consultas: 3, procedimientos: 2,
      contributivo: 1, subsidiado: 4, total: 5,
    });
  });
});
