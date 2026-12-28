// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { sivigilaJsonApi } from "./sivigila-json-api";

vi.mock("@/features/auth/session/session", () => ({ authSession: { refresh: vi.fn(), onForbidden: vi.fn(), onActivity: vi.fn(), onServerActivity: vi.fn() } }));
vi.mock("@/features/auth/session/token-store", () => ({ tokenStore: { getAccessToken: () => "token" } }));
afterEach(() => vi.unstubAllGlobals());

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
