import { afterEach, expect, it, vi } from "vitest";
import { authSession } from "../../features/auth/session/session";
import { tokenStore } from "../../features/auth/session/token-store";
import { createHttpClient, httpClient } from "./http-client";

const usuario = { id: "1", nombre_usuario: "ana", correo: "ana@example.test", nombre_completo: "Ana" };
const principal = { usuario, roles: ["lector"], permisos: ["private.view"] };
const tokens = { access_token: "synthetic-token", token_type: "bearer", expires_in: 600 };

afterEach(() => vi.unstubAllGlobals());

it("clears the session after two non-auth 401s without calling logout", async () => {
  const paths: string[] = [];
  const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async (url) => {
    const path = String(url).split("/auth/")[1];
    paths.push(String(url));
    if (path === "login" || path === "refresh") return Response.json(tokens);
    if (path === "me") return Response.json(principal);
    return Response.json({ detail: "No autenticado" }, { status: 401, headers: { "Retry-After": "7" } });
  });
  vi.stubGlobal("fetch", fetchImpl);
  await authSession.login({ identificador: "ana", contrasena: "synthetic-password" });
  expect(authSession.getSnapshot().status).toBe("authenticated");

  await expect(httpClient.get("/private-data")).rejects.toMatchObject({ status: 401, detail: "No autenticado", retryAfter: "7" });

  expect(paths.filter((path) => path.endsWith("/private-data"))).toHaveLength(2);
  expect(paths.filter((path) => path.endsWith("/auth/refresh"))).toHaveLength(1);
  expect(paths.some((path) => path.includes("/auth/logout"))).toBe(false);
  expect(authSession.getSnapshot()).toEqual({ status: "anonymous", user: null, roles: [], permissions: [] });
  expect(tokenStore.getAccessToken()).toBeNull();
  expect(authSession.hasPermission("private.view")).toBe(false);
});

it.each(["/auth/me", "/auth/login", "/auth/refresh", "/auth/logout"])("keeps %s excluded from local invalidation and retry", async (path) => {
  const onUnauthorized = vi.fn();
  const refreshSession = vi.fn();
  const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ detail: "No autenticado" }, { status: 401 }));
  const client = createHttpClient({ baseUrl: "/api", fetchImpl, onUnauthorized, refreshSession });
  await expect(client.post(path)).rejects.toMatchObject({ status: 401, detail: "No autenticado" });
  expect(onUnauthorized).not.toHaveBeenCalled();
  expect(refreshSession).not.toHaveBeenCalled();
  expect(fetchImpl).toHaveBeenCalledTimes(1);
});

it("preserves successful refresh-and-retry without local invalidation", async () => {
  const onUnauthorized = vi.fn();
  const refreshSession = vi.fn().mockResolvedValue(undefined);
  const fetchImpl = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({}, { status: 401 }))
    .mockResolvedValueOnce(Response.json({ private: true }));
  const client = createHttpClient({ baseUrl: "/api", fetchImpl, onUnauthorized, refreshSession });
  expect(await client.get("/private-data")).toEqual({ private: true });
  expect(refreshSession).toHaveBeenCalledTimes(1);
  expect(fetchImpl).toHaveBeenCalledTimes(2);
  expect(onUnauthorized).not.toHaveBeenCalled();
});
