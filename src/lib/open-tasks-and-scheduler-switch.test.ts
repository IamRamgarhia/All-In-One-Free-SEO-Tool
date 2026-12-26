import { execFileSync } from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";

describe("SEO_DISABLE_SCHEDULER", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("stops the dashboard's own nudge too, not just the timer", async () => {
    vi.stubEnv("SEO_DISABLE_SCHEDULER", "1");
    const getSetting = vi.fn(async () => null);
    vi.doMock("./settings-store", () => ({ getSetting, setSetting: vi.fn() }));
    const { tickScheduler } = await import("./scheduler");
    await tickScheduler();
    expect(getSetting).not.toHaveBeenCalled();
  });
});

describe("counting open tasks", () => {
  it('never asks SQL for "not done", which counts skipped tasks as open', () => {
    let hits = "";
    try {
      hits = execFileSync(
        "git",
        ["grep", "-nE", 'ne\\(tasks\\.status, "done"\\)', "--", "src", ":!*.test.ts"],
        { encoding: "utf8" },
      );
    } catch (err) {
      // git grep exits 1 for "no matches"; anything else is a real failure.
      if ((err as { status?: number }).status !== 1) throw err;
    }
    expect(hits).toBe("");
  });
});
