import { describe, expect, it } from "vitest";
import { splitDocumentByProvider } from "./reconciliation";
import type { ReconciliationDetail } from "./types";

type Doc = { usuarios: { consecutivo: number; servicios: Record<string, unknown[]> }[] };
const make = (): Doc => ({
  usuarios: [
    { consecutivo: 1, servicios: { consultas: [{ codPrestador: "" }], procedimientos: [{ codPrestador: "" }] } },
    { consecutivo: 2, servicios: { consultas: [{ codPrestador: "" }], procedimientos: [] } },
    { consecutivo: 3, servicios: { consultas: [], procedimientos: [{ codPrestador: "" }], otrosServicios: [{ x: 1 }] } },
    { consecutivo: 4, servicios: { consultas: [{ codPrestador: "" }] } },
  ],
});
const detail = (usuario: number, tipo: "consultas" | "procedimientos", code: string): ReconciliationDetail => ({
  regimen: "subsidiado", archivo: "a.json", usuario_indice: usuario, tipo, servicio_indice: 0, fila: 0,
  cups_id_dia_mes: "", cups: "", documento: "", dia: "", mes: "", estado: "actualizado", sede: "S",
  cod_prestador_anterior: null, cod_prestador_nuevo: code,
}) as ReconciliationDetail;

const details = [
  detail(0, "consultas", "A"), detail(0, "procedimientos", "A"), detail(1, "consultas", "A"),
  detail(2, "procedimientos", "A"), detail(3, "consultas", "B"),
];

describe("JSON export rules", () => {
  it("omits empty consultas/procedimientos but keeps populated and other properties", () => {
    const [a] = splitDocumentByProvider(make(), "subsidiado", details);
    const users = (a.document as Doc).usuarios;
    expect(users[1].servicios).not.toHaveProperty("procedimientos");
    expect(users[2].servicios).not.toHaveProperty("consultas");
    expect(users[2].servicios.otrosServicios).toEqual([{ x: 1 }]);
    expect(users[0].servicios.consultas).toHaveLength(1);
    for (const user of users) for (const value of Object.values(user.servicios)) expect(value).not.toEqual([]);
  });

  it("renumbers consecutivo from 1 per file following the final order, without gaps", () => {
    const files = splitDocumentByProvider(make(), "subsidiado", details);
    expect(files.map(f => f.label).sort()).toEqual(["A", "B"].map(c => c));
    const a = files.find(f => f.label === "A")!.document as Doc;
    const b = files.find(f => f.label === "B")!.document as Doc;
    expect(a.usuarios.map(u => u.consecutivo)).toEqual([1, 2, 3]);
    expect(b.usuarios.map(u => u.consecutivo)).toEqual([1]);
  });

  it("never mutates the original document", () => {
    const original = make();
    const snapshot = JSON.stringify(original);
    splitDocumentByProvider(original, "subsidiado", details);
    expect(JSON.stringify(original)).toBe(snapshot);
  });
});

describe("service consecutivo", () => {
  it("renumbers consultas and procedimientos of each user from 1 without gaps", () => {
    const original = {
      usuarios: [{
        consecutivo: 1,
        servicios: {
          procedimientos: [
            { consecutivo: 1, codPrestador: "" }, { consecutivo: 2, codPrestador: "" },
            { consecutivo: 9, codPrestador: "" }, { consecutivo: 10, codPrestador: "" },
          ],
          consultas: [{ consecutivo: 4, codPrestador: "" }, { consecutivo: 7, codPrestador: "" }],
        },
      }],
    };
    const details = [
      detail(0, "procedimientos", "A"), { ...detail(0, "procedimientos", "B"), servicio_indice: 1 },
      { ...detail(0, "procedimientos", "A"), servicio_indice: 2 }, { ...detail(0, "procedimientos", "A"), servicio_indice: 3 },
      detail(0, "consultas", "A"), { ...detail(0, "consultas", "A"), servicio_indice: 1 },
    ];
    const a = splitDocumentByProvider(original, "subsidiado", details).find(f => f.label === "A")!.document as unknown as
      { usuarios: { servicios: { procedimientos: { consecutivo: number }[]; consultas: { consecutivo: number }[] } }[] };
    expect(a.usuarios[0].servicios.procedimientos.map(s => s.consecutivo)).toEqual([1, 2, 3]);
    expect(a.usuarios[0].servicios.consultas.map(s => s.consecutivo)).toEqual([1, 2]);
    expect(original.usuarios[0].servicios.procedimientos.map(s => s.consecutivo)).toEqual([1, 2, 9, 10]);
  });
});
