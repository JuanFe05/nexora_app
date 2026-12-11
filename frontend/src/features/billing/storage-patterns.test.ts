import { describe, expect, it } from "vitest";
import { patternError, previewTree, renamePatternFolder } from "./storage-patterns";

describe("storage patterns", () => {
  it("accepts the defaults and previews the documented tree", () => {
    expect(patternError("admision", "Admisiones", "{EMPRESA}/Admisiones/{NUMERO_ADMISION}/")).toBeNull();
    expect(patternError("transaccion", "Transacciones", "{EMPRESA}/Transacciones/{NUMERO_TRANSACCION}/")).toBeNull();
    expect(previewTree("admision", "{EMPRESA}/Admisiones/{NUMERO_ADMISION}/", "")).toBe(
      ["RUTA_BASE/", "└── EMPRESA_A/", "    └── Admisiones/", "        └── ADM-75006/", "            ├── HEV.pdf", "            ├── PDX.pdf", "            └── CRC.pdf"].join("\n"));
  });

  it.each([
    ["admision", "Admisiones", "{EMPRESA}/Admisiones/"],
    ["admision", "Admisiones", "Admisiones/{NUMERO_ADMISION}"],
    ["admision", "Admisiones", "{EMPRESA}/Admisiones/{NUMERO_TRANSACCION}"],
    ["admision", "Admisiones", "{EMPRESA}/Admisiones/{OTRA}/{NUMERO_ADMISION}"],
    ["admision", "Admisiones", "../{EMPRESA}/Admisiones/{NUMERO_ADMISION}"],
    ["admision", "Admisiones", "/{EMPRESA}/Admisiones/{NUMERO_ADMISION}"],
    ["admision", "Admisiones", "{EMPRESA}/Admisiones*/{NUMERO_ADMISION}"],
    ["admision", "Otra", "{EMPRESA}/Admisiones/{NUMERO_ADMISION}"],
  ] as const)("rejects %s %s %s", (kind, folder, pattern) => {
    expect(patternError(kind, folder, pattern)).not.toBeNull();
  });

  it("renames the folder segment of the pattern", () => {
    expect(renamePatternFolder("{EMPRESA}/Admisiones/{NUMERO_ADMISION}/", "Admisiones", "Ingresos")).toBe("{EMPRESA}/Ingresos/{NUMERO_ADMISION}/");
  });
});
