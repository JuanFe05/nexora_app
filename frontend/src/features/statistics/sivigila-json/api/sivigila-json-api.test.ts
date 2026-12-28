// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { sivigilaJsonApi } from "./sivigila-json-api";

vi.mock("@/features/auth/session/session", () => ({ authSession: { refresh: vi.fn(), onForbidden: vi.fn(), onActivity: vi.fn(), onServerActivity: vi.fn() } }));
vi.mock("@/features/auth/session/token-store", () => ({ tokenStore: { getAccessToken: () => "token" } }));
afterEach(() => vi.unstubAllGlobals());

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
