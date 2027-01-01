import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { browserRetryAt, resumeBrowserRankChecks, withRankBackoff } from "./rank-backoff";
import { resolveRank } from "./rank-resolve";
import { deleteSetting } from "./settings-store";

const providers = vi.hoisted(() => vi.fn());
vi.mock("./serp", () => ({ configuredSerpProviders: providers }));

const cooldown = 2 * 60 * 60 * 1000;
const blocked = async () => ({ position: null, error: "Unreadable page" });
const absent = async () => ({ position: null });

async function trip() {
  for (let i = 0; i < 3; i++) await withRankBackoff(blocked);
}

describe("browser rank backoff", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    providers.mockReturnValue([]);
  });

  afterEach(async () => {
    vi.useRealTimers();
    await deleteSetting("automation.rank_sweep.browser_backoff");
  });

  it("counts consecutive unreadable pages and browser exceptions, not readable misses", async () => {
    await withRankBackoff(blocked);
    await withRankBackoff(absent);
    await withRankBackoff(blocked);
    await withRankBackoff(blocked);
    expect(browserRetryAt()).toBeNull();
    await expect(withRankBackoff(async () => { throw new Error("Browser crashed"); }))
      .rejects.toThrow("Browser crashed");
    expect(browserRetryAt()).toBe(Date.now() + cooldown);
  });

  it("admits just one probe, renews the pause on failure and resumes on a readable absence", async () => {
    await trip();
    const check = vi.fn(blocked);
    vi.setSystemTime(Date.now() + cooldown - 1);
    await withRankBackoff(check);
    expect(check).not.toHaveBeenCalled();
    vi.setSystemTime(Date.now() + 1);
    await Promise.all([withRankBackoff(check), withRankBackoff(check)]);
    expect(check).toHaveBeenCalledTimes(1);
    expect(browserRetryAt()).toBe(Date.now() + cooldown);
    vi.setSystemTime(Date.now() + cooldown);
    await withRankBackoff(absent);
    await withRankBackoff(check);
    expect(check).toHaveBeenCalledTimes(2);
    expect(browserRetryAt()).toBeNull();
  });

  it("tries again at once when a person asks, and pauses again if it is still blocked", async () => {
    await trip();
    resumeBrowserRankChecks();
    const check = vi.fn(blocked);
    for (let i = 0; i < 5; i++) await withRankBackoff(check);
    expect(check).toHaveBeenCalledTimes(3);
    expect(browserRetryAt()).toBe(Date.now() + cooldown);
  });

  it("keeps GSC and configured providers available without letting their readings reset the pause", async () => {
    await trip();
    const opts = { query: "test", device: "desktop", domain: "example.org" } as const;
    const row = { ...opts, position: 7, impressions: 10, clicks: 1, dataDate: "2026-01-03" };
    expect(await resolveRank({
      ...opts,
      gscProperty: "sc-domain:example.org",
      snapshot: { rows: new Map([["test::desktop", row]]), latestDate: row.dataDate },
    })).toMatchObject({ source: "gsc", position: 7 });
    providers.mockReturnValueOnce([{
      id: "searxng",
      lookup: async () => ({ ok: true, position: 4, url: null, resultsScanned: 10 }),
    }]);
    expect(await resolveRank(opts)).toMatchObject({ source: "searxng", position: 4 });
    expect(await resolveRank(opts)).toMatchObject({
      source: "scrape", position: null, error: expect.stringContaining("paused until"),
    });
    expect(browserRetryAt()).toBe(Date.now() + cooldown);
  });
});
