import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/http/api-error";
import { errorMessage } from "./sync-format";
import { SUPPORT_MAX_BYTES, supportTypesFor, validatePdf } from "./support-types";

const pdf = (body = "%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF\n", name = "a.pdf", type = "application/pdf") => new File([body], name, { type });
const limit = 5 * 1024 * 1024;

describe("support types", () => {
  it("lists the ten admission supports in order, LDP and CRC mandatory, OTROS limited to three files", () => {
    const types = supportTypesFor("admision");
    expect(types.map((type) => type.code)).toEqual(["LDP", "CRC", "OPF", "HEV", "HUA", "HAM", "PDX", "TAP", "FAT", "OTROS"]);
    expect(types.filter((type) => type.required).map((type) => type.code)).toEqual(["LDP", "CRC"]);
    expect(types.filter((type) => type.maxFiles > 1).map((type) => [type.code, type.maxFiles])).toEqual([["OTROS", 3]]);
  });

  it("lists only LDP, OPF, HEV and PDX for transactions with LDP mandatory", () => {
    const types = supportTypesFor("transaccion");
    expect(types.map((type) => type.code)).toEqual(["LDP", "OPF", "HEV", "PDX"]);
    expect(types.filter((type) => type.required).map((type) => type.code)).toEqual(["LDP"]);
  });
});

describe("validatePdf", () => {
  it("accepts a real PDF", async () => expect(await validatePdf(pdf(), limit)).toBeNull());
  it("rejects an empty file", async () => expect(await validatePdf(pdf(""), limit)).toBe("El archivo está vacío y no puede procesarse."));
  it("rejects other declared MIME types", async () => expect(await validatePdf(pdf(undefined, "a.pdf", "text/plain"), limit)).toBe("Solo se permiten archivos PDF."));
  it("rejects a .pdf whose content is another format", async () =>
    expect(await validatePdf(pdf("PK\u0003\u0004 zip %%EOF"), limit)).toBe("Solo se permiten archivos PDF."));
  it("rejects truncated PDFs", async () => expect(await validatePdf(pdf("%PDF-1.4 cut"), limit)).toBe("Solo se permiten archivos PDF."));
  it("rejects files over the limit", async () => expect(await validatePdf(pdf(), 10)).toBe("El archivo supera el tamaño máximo permitido de 0 KB."));
});

describe("5 MiB support limit", () => {
  it("accepts a PDF of exactly 5 MiB and rejects one byte more", async () => {
    const body = (size: number) => "%PDF-1.4" + " ".repeat(size - 8 - 6) + "%%EOF\n";
    expect(await validatePdf(pdf(body(SUPPORT_MAX_BYTES)), SUPPORT_MAX_BYTES)).toBeNull();
    expect(await validatePdf(pdf(body(SUPPORT_MAX_BYTES + 1)), SUPPORT_MAX_BYTES)).toBe("El archivo supera el tamaño máximo permitido de 5 MB.");
  });
  it("maps an HTTP 413 to the size message", () => {
    expect(errorMessage(new ApiError(413, "No se pudo completar la solicitud.", null), "x")).toBe("El archivo supera el tamaño máximo permitido de 5 MB.");
  });
});
