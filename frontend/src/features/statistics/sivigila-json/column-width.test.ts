import { expect, it } from "vitest";
import { columnWidthClass } from "./column-width";

it("sizes columns from the longest value or header so dates and codes are never squeezed", () => {
  expect(columnWidthClass("tipo", ["CC", "TI"])).toBe("min-w-[6rem]");
  expect(columnWidthClass("fechaInicioAtencion", ["2025-03-05 08:30"])).toBe("min-w-[12rem]");
  expect(columnWidthClass("codConsulta", ["890201"])).toBe("min-w-[9rem]");
  expect(columnWidthClass("CUPS_ID_DIA_MES", ["8902010012" + "05" + "MARZO"])).toBe("min-w-[12rem]");
  expect(columnWidthClass("CUPS_ID_DIA_MES", ["X".repeat(30)])).toBe("min-w-[16rem]");
});

it("ignores empty values and uses the header when values are missing", () => {
  expect(columnWidthClass("numNota", [null, undefined])).toBe("min-w-[6rem]");
  expect(columnWidthClass("numDocumentoUsuario", [null])).toBe("min-w-[12rem]");
});
