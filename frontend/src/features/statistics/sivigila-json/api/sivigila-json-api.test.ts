// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { sivigilaJsonApi } from "./sivigila-json-api";

vi.mock("@/features/auth/session/session", () => ({ authSession: { refresh: vi.fn(), onForbidden: vi.fn(), onActivity: vi.fn(), onServerActivity: vi.fn() } }));
vi.mock("@/features/auth/session/token-store", () => ({ tokenStore: { getAccessToken: () => "token" } }));
afterEach(() => vi.unstubAllGlobals());

it("uses module catalogs and posts originals with deduplicated applied filters", async () => {
  const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(new Response("{}", { headers: { "Content-Type": "application/json" } })));
  vi.stubGlobal("fetch", fetchMock);
  const signal = new AbortController().signal;
  await sivigilaJsonApi.fetchSites(signal);
  await sivigilaJsonApi.fetchCompanies(signal);
  await sivigilaJsonApi.fetchProductLines(signal);
  expect(fetchMock.mock.calls.slice(0, 3).map(([url]) => String(url).split("/sivigila-json")[1])).toEqual(["/filters/sites", "/filters/companies", "/filters/product-lines"]);
  const archivos = [{ regimen: "subsidiado" as const, nombre: "a.json", documento: { usuarios: [] } }];
  await sivigilaJsonApi.conciliar(archivos, { startDate: "2025-03-01", endDate: "2025-03-31", sites: [1, 1, 2], companies: [3], productLines: [4] }, signal);
  const [url, init] = fetchMock.mock.calls[3] as [string, RequestInit];
  const params = new URL(url, "http://localhost").searchParams;
  expect(params.get("fecha_inicial")).toBe("2025-03-01");
  expect(params.get("fecha_final")).toBe("2025-03-31");
  expect(params.getAll("sedes")).toEqual(["1", "2"]);
  expect(params.getAll("empresas")).toEqual(["3"]);
  expect(params.getAll("lineas")).toEqual(["4"]);
  expect(init.method).toBe("POST");
  expect(JSON.parse(init.body as string)).toEqual({ archivos });
  expect(init.signal).toBe(signal);
});


it("posts the raw file to procesar with the regime and returns the processed result", async () => {
  const result = { regimen: "contributivo", nombre: "a b.json", tamano: 2, num_factura: "F1", num_documento_id_obligado: "900", total_usuarios: 1, tablas: {} };
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(result), { headers: { "Content-Type": "application/json" } }));
  vi.stubGlobal("fetch", fetchMock);
  const file = new File(["{}"], "a b.json");
  await expect(sivigilaJsonApi.procesar("contributivo", file)).resolves.toEqual(result);
  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
  expect(url).toContain("/statistics/administrative/sivigila-json/procesar?regimen=contributivo&nombre=a+b.json");
  expect(init.method).toBe("POST");
  expect(init.body).toBe(file);
  expect(new Headers(init.headers).get("Authorization")).toBe("Bearer token");
});

it("posts processed rows to exportar and never reads server state", async () => {
  const fetchMock = vi.fn().mockResolvedValue(new Response(new Blob(["x"]), { headers: { "Content-Type": "text/csv" } }));
  vi.stubGlobal("fetch", fetchMock);
  const body = { tabla: "usuarios" as const, formato: "csv" as const, columnas: [{ id: "consecutivo", type: "text" as const }], filas: [{ consecutivo: "01" }] };
  await sivigilaJsonApi.exportar(body, new AbortController().signal);
  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
  expect(url).toContain("/statistics/administrative/sivigila-json/exportar");
  expect(init.method).toBe("POST");
  expect(JSON.parse(init.body as string)).toEqual(body);
  expect(fetchMock.mock.calls.every(([target]) => !String(target).endsWith("/datos"))).toBe(true);
});
