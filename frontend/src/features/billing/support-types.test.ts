import { describe, expect, it } from "vitest";
import { SUPPORT_TYPES, validatePdf } from "./support-types";

const pdf = (body = "%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF\n", name = "a.pdf", type = "application/pdf") => new File([body], name, { type });
const limit = 20 * 1024 * 1024;

describe("support types", () => {
  it("defines exactly the eight support types, only OTROS accepting several files", () => {
    expect(SUPPORT_TYPES.map((type) => type.code)).toEqual(["HEV", "PDX", "CRC", "TAP", "OPF", "LDP", "HAM", "OTROS"]);
    expect(SUPPORT_TYPES.filter((type) => type.multiple).map((type) => type.code)).toEqual(["OTROS"]);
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
