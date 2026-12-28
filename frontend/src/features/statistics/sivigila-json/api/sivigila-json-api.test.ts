// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { httpClient } from "@/lib/http/http-client";
import { sivigilaJsonApi } from "./sivigila-json-api";

vi.mock("@/features/auth/session/session", () => ({ authSession: { refresh: vi.fn(), onForbidden: vi.fn(), onActivity: vi.fn(), onServerActivity: vi.fn() } }));
vi.mock("@/features/auth/session/token-store", () => ({ tokenStore: { getAccessToken: () => "token" } }));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("posts the untouched file as JSON to its regime with the session token", async () => {
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ nombre: "a b.json" }), { headers: { "Content-Type": "application/json" } }));
  vi.stubGlobal("fetch", fetchMock);
  const file = new File(["{}"], "a b.json");
  await expect(sivigilaJsonApi.upload("contributivo", file)).resolves.toEqual({ nombre: "a b.json" });
  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
  expect(url).toContain("/statistics/administrative/sivigila-json/contributivo?nombre=a+b.json");
  expect(init.method).toBe("POST");
  expect(init.body).toBe(file);
  expect(new Headers(init.headers).get("Content-Type")).toBe("application/json");
  expect(new Headers(init.headers).get("Authorization")).toBe("Bearer token");
});

it("queries and exports consolidated data and clears both regimes at the root", async () => {
  const get = vi.spyOn(httpClient, "get").mockResolvedValue({});
  const remove = vi.spyOn(httpClient, "delete").mockResolvedValue(undefined);
  const signal = new AbortController().signal;
  await sivigilaJsonApi.fetchData(signal);
  expect(get).toHaveBeenLastCalledWith("/statistics/administrative/sivigila-json/datos", { signal });
  await sivigilaJsonApi.download("usuarios", [{ id: "tipoRegimen", type: "text" }, { id: "archivoOrigen", type: "text" }], "xlsx", signal);
  expect(get).toHaveBeenLastCalledWith("/statistics/administrative/sivigila-json/export?tabla=usuarios&formato=xlsx&columnas=tipoRegimen%3Atext&columnas=archivoOrigen%3Atext", { signal, responseType: "blob" });
  await sivigilaJsonApi.clear(signal);
  expect(remove).toHaveBeenCalledWith("/statistics/administrative/sivigila-json", { signal });
});
