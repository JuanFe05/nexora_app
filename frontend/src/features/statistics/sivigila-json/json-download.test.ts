import { describe, expect, it } from "vitest";
import { jsonDownloadEntries } from "./json-download";
import type { ProcessedFile, ReconciliationDetail } from "./types";

const original = { usuarios: [{ servicios: { consultas: [{ codPrestador: "old", CUPS_ID_DIA_MES: "x", valor: 1 }], procedimientos: [] } }] };
const file = { nombre: "a.json", tablas: {} } as unknown as ProcessedFile;
const detalle = [{ regimen: "subsidiado", archivo: "a.json", usuario_indice: 0, tipo: "consultas", servicio_indice: 0, fila: 0, estado: "actualizado", sede: "SEDE 3", cod_prestador_nuevo: "762750239506" } as unknown as ReconciliationDetail];

describe("jsonDownloadEntries", () => {
  it("names each file Notificacion_<Regimen>_<SEDE> with no SIVIGILA, with BOM, CRLF and patched codPrestador", async () => {
    const [entry] = jsonDownloadEntries({ subsidiado: file }, { subsidiado: original }, detalle);
    expect(entry.name).toBe("Notificacion_Subsidiado_SEDE_3.json");
    const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(entry.data);
    expect(text.charCodeAt(0)).toBe(0xfeff);
    expect(text).toContain("\r\n");
    const parsed = JSON.parse(text.slice(1));
    expect(parsed.usuarios[0].servicios.consultas[0]).toMatchObject({ codPrestador: "762750239506" });
    expect(parsed.usuarios[0].servicios.consultas[0]).not.toHaveProperty("CUPS_ID_DIA_MES");
  });

  it("skips a regime without its original document", () => {
    expect(jsonDownloadEntries({ subsidiado: file }, {}, detalle)).toEqual([]);
  });
});
