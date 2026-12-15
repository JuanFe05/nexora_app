import { describe, expect, it } from "vitest";
import { supportTypesFor, validatePdf } from "./support-types";

const pdf = (body = "%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF\n", name = "a.pdf", type = "application/pdf") => new File([body], name, { type });
const limit = 20 * 1024 * 1024;

describe("support types", () => {
  it("lists the ten admission supports in order, LDP and CRC mandatory, OTROS limited to three files", () => {
    const types = supportTypesFor("admision");
    expect(types.map((type) => type.code)).toEqual(["LDP", "CRC", "OPF", "HEV", "HUA", "HAM", "PDX", "TAP", "FAT", "OTROS"]);
    expect(types.filter((type) => type.required).map((type) => type.code)).toEqual(["LDP", "CRC"]);
    expect(types.filter((type) => type.maxFiles > 1).map((type) => [type.code, type.maxFiles])).toEqual([["OTROS", 3]]);
  });

  it("lists only LDP, OPF and PDX for transactions with LDP mandatory", () => {
    const types = supportTypesFor("transaccion");
    expect(types.map((type) => type.code)).toEqual(["LDP", "OPF", "PDX"]);
    expect(types.filter((type) => type.required).map((type) => type.code)).toEqual(["LDP"]);
  });
});

describe("validatePdf", () => {
  it("accepts a real PDF", async () => expect(await validatePdf(pdf(), limit)).toBeNull());
  it("rejects an empty file", async () => expect(await validatePdf(pdf(""), limit)).toBe("El archivo está vacío."));
  it("rejects other declared MIME types", async () => expect(await validatePdf(pdf(undefined, "a.pdf", "text/plain"), limit)).toBe("Solo se aceptan archivos PDF."));
  it("rejects a .pdf whose content is another format", async () =>
    expect(await validatePdf(pdf("PK\u0003\u0004 zip %%EOF"), limit)).toBe("El contenido no corresponde a un PDF válido."));
  it("rejects truncated PDFs", async () => expect(await validatePdf(pdf("%PDF-1.4 cut"), limit)).toBe("El PDF está incompleto o dañado."));
  it("rejects files over the limit", async () => expect(await validatePdf(pdf(), 10)).toBe("El archivo supera el límite de 0 KB."));
});
