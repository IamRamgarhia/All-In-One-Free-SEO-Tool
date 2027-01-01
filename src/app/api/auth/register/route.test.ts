import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { expectedToken } from "@/lib/password-token";

const state = vi.hoisted(() => ({
  accounts: false,
  cookie: undefined as string | undefined,
  registerUser: vi.fn(),
  acceptInvite: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "stb_auth" && state.cookie !== undefined
        ? { name, value: state.cookie }
        : undefined,
  }),
}));
vi.mock("@/lib/auth", () => ({
  accountsEnabled: () => state.accounts,
  issueSession: vi.fn(),
  registerUser: state.registerUser,
}));
vi.mock("@/lib/invites", () => ({ acceptInvite: state.acceptInvite }));
vi.mock("@/db/client", () => ({
  db: {
    select: () => ({ from: () => ({ where: () => ({ get: () => undefined }) }) }),
  },
}));

import { POST } from "./route";

const register = (body: object) =>
  POST(
    new Request("http://localhost/api/auth/register", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  );
const owner = { email: "a@example.com", password: "a long enough passphrase" };

describe("first owner registration", () => {
  beforeEach(() => {
    state.accounts = false;
    state.cookie = undefined;
    state.registerUser.mockReset().mockResolvedValue({ ok: true, user: { id: 1 } });
    state.acceptInvite.mockReset().mockResolvedValue({ ok: true, userId: 2 });
    vi.stubEnv("APP_PASSWORD", "shared-password");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("is refused without the workspace password", async () => {
    expect((await register(owner)).status).toBe(401);
    expect(state.registerUser).not.toHaveBeenCalled();
  });

  it("is refused with a wrong cookie", async () => {
    state.cookie = await expectedToken("another-password");
    expect((await register(owner)).status).toBe(401);
    expect(state.registerUser).not.toHaveBeenCalled();
  });

  it("works after signing in with the workspace password", async () => {
    state.cookie = await expectedToken("shared-password");
    expect((await register(owner)).status).toBe(200);
    expect(state.registerUser).toHaveBeenCalledOnce();
  });

  it("stays open when no workspace password is set", async () => {
    vi.stubEnv("APP_PASSWORD", "");
    expect((await register(owner)).status).toBe(200);
  });

  it("still lets an invited user in without the workspace password", async () => {
    state.accounts = true;
    expect((await register({ token: "t", password: owner.password })).status).toBe(200);
    expect(state.acceptInvite).toHaveBeenCalledOnce();
  });
});
