import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** The hand-off between a page and the chat app, on a throwaway database. */

const dirs: string[] = [];

beforeEach(() => {
  const dir = mkdtempSync(join(tmpdir(), "seo-mcp-ai-"));
  dirs.push(dir);
  process.env.SEO_DB_PATH = join(dir, "test.db");
  process.env.SEO_DATA_DIR = dir;
  execFileSync(process.execPath, [join(process.cwd(), "scripts/migrate.cjs")], {
    env: process.env,
    stdio: "ignore",
  });
  // The connection is opened at module scope from SEO_DB_PATH.
  vi.resetModules();
}, 60_000);

afterAll(() => {
  for (const dir of dirs) {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      /* windows file locks */
    }
  }
});

const ask = {
  system: "Write a title.",
  user: "A page about soap.",
  maxTokens: 100,
  timeoutMs: 0,
};

describe("asking the connected chat app", () => {
  it("fails at once when nobody is waiting for work", async () => {
    const q = await import("./queue");
    const started = Date.now();
    expect(await q.askConnectedApp(ask)).toEqual({ ok: false, reason: "not_listening" });
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it("never asks the chat app from inside a tool that chat app called", async () => {
    const q = await import("./queue");
    await q.noteWorker();
    expect(await q.duringToolCall(() => q.askConnectedApp(ask))).toEqual({
      ok: false,
      reason: "not_listening",
    });
  });

  it("returns what the chat app wrote", async () => {
    const q = await import("./queue");
    await q.noteWorker();
    const asked = q.askConnectedApp(ask, 20, 5_000);
    const [row] = await q.waitForRequests({ waitMs: 3_000, max: 3 });
    expect(row.user).toBe(ask.user);
    await q.answerRequest(row.id, "Handmade soap", "claude-ai 1.0");
    expect(await asked).toEqual({
      ok: true,
      text: "Handmade soap",
      answeredBy: "claude-ai 1.0",
    });
  });

  it("does not give one request to two sessions", async () => {
    const q = await import("./queue");
    await q.noteWorker();
    const asked = q.askConnectedApp(ask, 20, 1_000);
    const [row] = await q.waitForRequests({ waitMs: 900, max: 3 });
    expect(q.claimRequests(3)).toEqual([]);
    await q.answerRequest(row.id, "x", null);
    await asked;
  });

  it("keeps an answer that arrives after the page gave up", async () => {
    const q = await import("./queue");
    await q.noteWorker();
    const asked = q.askConnectedApp(ask, 20, 300);
    const [row] = await q.waitForRequests({ waitMs: 250, max: 1 });
    expect(await asked).toEqual({ ok: false, reason: "timeout" });
    expect(await q.answerRequest(row.id, "Late title", null)).toEqual({ ok: true, late: true });
    // The same button again: no new work, the stored answer.
    expect(await q.askConnectedApp(ask, 20, 300)).toMatchObject({ ok: true, text: "Late title" });
  });

  it("takes nothing once the chat app has left", async () => {
    const q = await import("./queue");
    await q.noteWorker();
    const asked = q.askConnectedApp(ask, 20, 200);
    const gone = AbortSignal.abort();
    expect(await q.waitForRequests({ waitMs: 100, max: 1, signal: gone })).toEqual([]);
    await asked;
  });
});
