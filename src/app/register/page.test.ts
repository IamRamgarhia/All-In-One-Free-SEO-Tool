import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { expectedToken } from "@/lib/password-token";

const state = vi.hoisted(() => ({ cookie: undefined as string | undefined }));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "stb_auth" && state.cookie !== undefined
        ? { name, value: state.cookie }
        : undefined,
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));
vi.mock("@/lib/auth", () => ({ accountsEnabled: () => false }));
vi.mock("./account-form", () => ({ AccountForm: () => null }));

import RegisterPage from "./page";

describe("the owner setup page", () => {
  beforeEach(() => {
    state.cookie = undefined;
    vi.stubEnv("APP_PASSWORD", "shared-password");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("asks for the workspace password before showing the form", async () => {
    await expect(RegisterPage()).rejects.toThrow("redirect /login?next=/register");
  });

  it("shows the form after signing in with the workspace password", async () => {
    state.cookie = await expectedToken("shared-password");
    await expect(RegisterPage()).resolves.toBeTruthy();
  });

  it("shows the form when no workspace password is set", async () => {
    vi.stubEnv("APP_PASSWORD", "");
    await expect(RegisterPage()).resolves.toBeTruthy();
  });
});
