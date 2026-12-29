// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { ToastProvider } from "@/components/shared/toast/toast-provider";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { sha256Hex } from "../sha256";
import type { ProcessedFile, TableId } from "../types";
import { consolidate } from "../consolidate";
import SivigilaJsonPage from "./sivigila-json-page";

afterEach(cleanup);

const table = (columns: string[], rows: Record<string, unknown>[]) => ({ columns: columns.map((id) => ({ id, label: id, type: "text" as const })), rows });
function processed(regimen: "subsidiado" | "contributivo", users: number): ProcessedFile {
  const rows = (n: number) => Array.from({ length: n }, (_, index) => ({ valor: String(index) }));
  return {
    regimen, nombre: `${regimen}.json`, tamano: 1, num_factura: "F1", num_documento_id_obligado: "900", total_usuarios: users,
    tablas: {
      transaccion: table(["valor"], rows(1)),
      usuarios: table(["valor"], rows(users)),
      consultas: table(["valor", "CUPS_ID_DIA_MES"], rows(2)),
      procedimientos: table(["valor"], rows(3)),
    } satisfies Record<TableId, ReturnType<typeof table>>,
  };
}

it("consolidates both regimes with real counts and a union of columns", () => {
  const result = consolidate({ subsidiado: processed("subsidiado", 4), contributivo: processed("contributivo", 1) });
  expect(result.totales).toEqual({ transaccion: 2, usuarios: 5, consultas: 4, procedimientos: 6 });
  expect(result.regimenes).toEqual({ subsidiado: 1 + 4 + 2 + 3, contributivo: 1 + 1 + 2 + 3 });
  expect(result.tables.consultas.columns.map((c) => c.id)).toEqual(["valor", "CUPS_ID_DIA_MES"]);
  expect(result.tables.usuarios.rows).toHaveLength(5);
});

it("counts zero for a regime that was never processed", () => {
  const result = consolidate({ contributivo: processed("contributivo", 2) });
  expect(result.regimenes.subsidiado).toBe(0);
  expect(result.totales.usuarios).toBe(2);
});

it("hashes file content with SHA-256 in the browser", async () => {
  expect(await sha256Hex(new File(["abc"], "a.json"))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

it("starts empty, without indicators and with Limpiar disabled", () => {
  render(<SivigilaJsonPage />, { wrapper: ToastProvider });
  expect(screen.getByRole("heading", { name: "Validación JSON" })).toBeVisible();
  expect(screen.getByRole("heading", { name: "Resultados" })).toBeVisible();
  expect(screen.getByText("Selecciona un período y presiona Consultar.")).toBeVisible();
  expect(screen.queryByLabelText("Indicadores")).not.toBeInTheDocument();
  for (const button of screen.getAllByRole("button", { name: "Limpiar" })) expect(button).toBeDisabled();
});
