import { afterEach, expect, it, vi } from "vitest";
import { httpClient } from "@/lib/http/http-client";
import { getUser, getExceptions, getEffectivePermissions, setException, removeException } from "./user-access-api";
afterEach(() => vi.restoreAllMocks());
it("uses encoded public API paths, cancellation and exact exception bodies", async () => {
 const get = vi.spyOn(httpClient, "get").mockResolvedValue([]);
 const put = vi.spyOn(httpClient, "put").mockResolvedValue({ permiso: "a.b", tipo: "otorgado" });
 const remove = vi.spyOn(httpClient, "delete").mockResolvedValue(undefined);
 const signal = new AbortController().signal;
 await getUser("u/x", signal); expect(get).toHaveBeenLastCalledWith("/users/u%2Fx", { signal });
 await getExceptions("u/x", signal); expect(get).toHaveBeenLastCalledWith("/users/u%2Fx/permissions", { signal });
 await getEffectivePermissions("u/x", signal); expect(get).toHaveBeenLastCalledWith("/users/u%2Fx/effective-permissions", { signal });
 for (const tipo of ["otorgado", "revocado"] as const) { await setException("u/x", "p/x", tipo); expect(put).toHaveBeenLastCalledWith("/users/u%2Fx/permissions/p%2Fx", { body: { tipo } }); }
 await removeException("u/x", "p/x"); expect(remove).toHaveBeenCalledWith("/users/u%2Fx/permissions/p%2Fx");
});
