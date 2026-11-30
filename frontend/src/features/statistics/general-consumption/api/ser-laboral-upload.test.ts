import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createHttpClient } from "@/lib/http/http-client";
import { uploadSerLaboral } from "./ser-laboral-upload";

const { post } = vi.hoisted(() => ({ post: vi.fn() }));

vi.mock("@/lib/http/http-client", () => ({
  createHttpClient: vi.fn(() => ({ post })),
}));
vi.mock("@/features/auth/session/session", () => ({
  authSession: {
    refresh: vi.fn(),
    onForbidden: vi.fn(),
    onActivity: vi.fn(),
    onServerActivity: vi.fn(),
  },
}));
vi.mock("@/features/auth/session/token-store", () => ({
  tokenStore: { getAccessToken: vi.fn() },
}));

afterEach(() => vi.resetAllMocks());
beforeEach(() => {
  vi.mocked(createHttpClient).mockReturnValue({ post } as unknown as ReturnType<typeof createHttpClient>);
  post.mockResolvedValue({ ser_laboral_id: "token" });
});

it("keeps the General Consumption upload endpoint as the default", async () => {
  const file = new File(["synthetic"], "ser-laboral.csv", { type: "text/csv" });
  const signal = new AbortController().signal;

  await uploadSerLaboral(file, signal);
  expect(post).toHaveBeenLastCalledWith(
    "/statistics/administrative/general-consumption/ser-laboral",
    { signal },
  );
});

it("accepts an explicit feature upload route", async () => {
  const file = new File(["synthetic"], "ser-laboral.csv", { type: "text/csv" });
  const signal = new AbortController().signal;
  const endpoint = "/statistics/administrative/management-secretariat/detailed-invoices/ser-laboral";

  await uploadSerLaboral(file, signal, endpoint);
  expect(post).toHaveBeenLastCalledWith(endpoint, { signal });
});
