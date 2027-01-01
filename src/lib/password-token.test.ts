import { createHash } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** A fresh server process: the secret is read once per process. */
async function install(env: Record<string, string>) {
  vi.resetModules();
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  return (await import("./password-token")).expectedToken;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the shared-password cookie", () => {
  it("survives a restart, and changes with the password", async () => {
    const first = await install({ SEO_SESSION_SECRET: "one" });
    const token = await first("pw");
    expect(await first("other")).not.toBe(token);
    const restarted = await install({ SEO_SESSION_SECRET: "one" });
    expect(await restarted("pw")).toBe(token);
  });

  it("cannot be computed from the password alone", async () => {
    const token = await (await install({ SEO_SESSION_SECRET: "one" }))("pw");
    expect(token).not.toBe(createHash("sha256").update("pw.v1").digest("hex"));
    expect(await (await install({ SEO_SESSION_SECRET: "two" }))("pw")).not.toBe(token);
  });

  it("nor when the data folder cannot be written", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    // The secret of an app run from this folder would be found otherwise.
    const empty = mkdtempSync(path.join(tmpdir(), "seo-token-"));
    vi.spyOn(process, "cwd").mockReturnValue(empty);
    const env = {
      APP_PASSWORD: "pw",
      SEO_SESSION_SECRET: "",
      // A path below a file: neither readable nor creatable.
      SEO_DATA_DIR: path.join(__filename, "data"),
    };
    const a = await (await install(env))("pw");
    expect(await (await install(env))("pw")).not.toBe(a);
  });

  it("outlives Next dropping the variable when .env.local is edited", async () => {
    const expectedToken = await install({ SEO_SESSION_SECRET: "one" });
    const token = await expectedToken("pw");
    vi.stubEnv("SEO_SESSION_SECRET", undefined);
    expect(await expectedToken("pw")).toBe(token);
    expect(process.env.SEO_SESSION_SECRET).toBe("one");
  });
});

describe("signing in with the shared password", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("APP_PASSWORD", "shared-password");
    vi.stubEnv("SEO_SESSION_SECRET", "");
    vi.stubEnv("SEO_DATA_DIR", mkdtempSync(path.join(tmpdir(), "seo-token-")));
    vi.stubGlobal("fetch", async () => Response.json({ mode: "password" }));
  });

  it("gives a cookie the gate accepts, and the old kind is refused", async () => {
    const { POST } = await import("@/app/api/auth/login/route");
    const { proxy } = await import("@/proxy");
    const open = (cookie: string) =>
      proxy(new NextRequest("http://localhost:3000/tasks", { headers: { cookie } }));

    const login = await POST(
      new NextRequest("http://localhost:3000/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ password: "shared-password" }),
      }),
    );
    const cookie = login.cookies.get("stb_auth")?.value;
    expect((await open(`stb_auth=${cookie}`)).status).toBe(200);

    const old = createHash("sha256").update("shared-password.v1").digest("hex");
    expect((await open(`stb_auth=${old}`)).status).toBe(401);
  });
});
