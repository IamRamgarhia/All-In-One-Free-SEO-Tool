import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  registerUser: vi.fn(),
  acceptInvite: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  accountsEnabled: () => false,
  issueSession: vi.fn(),
  registerUser: state.registerUser,
}));
vi.mock("@/lib/invites", () => ({ acceptInvite: state.acceptInvite }));

import { POST } from "./route";

const register = (headers: Record<string, string>, body: object = {}) =>
  POST(
    new Request("http://localhost:3000/api/auth/register", {
      method: "POST",
      headers: { host: "localhost:3000", ...headers },
      body: JSON.stringify({
        email: "a@example.com",
        password: "a long enough passphrase",
        ...body,
      }),
    }),
  );

describe("owner registration from another website", () => {
  beforeEach(() => {
    state.registerUser.mockReset().mockResolvedValue({ ok: true, user: { id: 1 } });
    state.acceptInvite.mockReset().mockResolvedValue({ ok: true, userId: 2 });
  });

  it("is refused when the browser marks the request as cross-site", async () => {
    const res = await register({ "sec-fetch-site": "cross-site" });
    expect(res.status).toBe(403);
    expect(state.registerUser).not.toHaveBeenCalled();
  });

  it("is refused on the Origin header alone, for older browsers", async () => {
    const res = await register({ origin: "https://other.example" });
    expect(res.status).toBe(403);
    expect(state.registerUser).not.toHaveBeenCalled();
  });

  it("still works from the app's own page", async () => {
    const res = await register({
      "sec-fetch-site": "same-origin",
      origin: "http://localhost:3000",
    });
    expect(res.status).toBe(200);
  });

  it("still works behind a reverse proxy that rewrites Host", async () => {
    const res = await register({
      "sec-fetch-site": "same-origin",
      origin: "https://seo.example.com",
    });
    expect(res.status).toBe(200);
  });

  it("leaves invites alone, because they carry their own secret", async () => {
    const res = await register({ "sec-fetch-site": "cross-site" }, { token: "t" });
    expect(res.status).toBe(200);
    expect(state.acceptInvite).toHaveBeenCalledOnce();
  });

  it("still works from a script, which sends neither header", async () => {
    expect((await register({})).status).toBe(200);
  });
});
