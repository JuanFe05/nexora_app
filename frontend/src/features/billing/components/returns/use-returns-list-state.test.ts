// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useReturnsListState, useReturnsPagedQuery } from "./use-returns-list-state";
const session = vi.hoisted(() => ({state:{status:"authenticated",user:{id:"logout-user"} as {id:string}|null}, listeners:[] as (()=>void)[]}));
vi.mock("@/features/auth/session/session", () => ({authSession:{getSnapshot:()=>session.state,subscribe:(listener:()=>void)=>{session.listeners.push(listener);return ()=>{};}}}));
let id = "new-user";
vi.mock("@/features/auth/use-auth", () => ({ useAuth: () => ({ user: { id } }) }));
afterEach(() => { cleanup(); sessionStorage.clear(); });
it("clears only the logging-out user's state even with no mounted list", () => {
 sessionStorage.setItem("billing:returns:logout-user:mias", "stored");
 sessionStorage.setItem("billing:returns:logout-user:gestionadas", "stored");
 sessionStorage.setItem("billing:returns:other:mias", "keep");
 session.state = {status:"anonymous",user:null}; session.listeners.forEach(listener => listener());
 expect(sessionStorage.getItem("billing:returns:logout-user:mias")).toBeNull();
 expect(sessionStorage.getItem("billing:returns:logout-user:gestionadas")).toBeNull();
 expect(sessionStorage.getItem("billing:returns:other:mias")).toBe("keep");
});
it("does not hide new rows with another user's stale page and filters", () => {
 const saved = {applied:{vista:"mias",numero:"old"},page:9,pageSize:25};
 sessionStorage.setItem("billing:returns:old-user:mias", JSON.stringify(saved));
 sessionStorage.setItem("billing:returns:mias", JSON.stringify(saved));
 const {result} = renderHook(() => useReturnsListState("mias"));
 expect(result.current.initial).toEqual({applied:{vista:"mias"},page:1,pageSize:10});
});
it.each(["mias", "gestionadas"] as const)("keeps the same user's applied filters and page across remounts in %s", async view => {
 id = "same-user";
 const fetcher = vi.fn(async () => ({items:[],total:100}));
 const hook = renderHook(() => { const state = useReturnsListState(view); const query = useReturnsPagedQuery(view, state.applied, state.initial, fetcher); return {state,query}; });
 await act(async () => { hook.result.current.state.setApplied({vista:view,numero:"123"}); hook.result.current.query.setPage(3); });
 hook.unmount();
 const {result} = renderHook(() => useReturnsListState(view));
 expect(result.current.initial).toEqual({applied:{vista:view,numero:"123"},page:3,pageSize:10});
});
