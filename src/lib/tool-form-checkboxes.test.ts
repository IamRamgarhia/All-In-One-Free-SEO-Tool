import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/action-guard", () => ({ guardAction: vi.fn() }));
vi.mock("@/lib/tool-runs", () => ({ saveToolRun: vi.fn(async () => undefined) }));
const crawlSite = vi.hoisted(() => vi.fn());
const discoverBacklinks = vi.hoisted(() => vi.fn(async () => ({})));
vi.mock("@/lib/backlink-discovery", () => ({ discoverBacklinks }));
vi.mock("@/lib/sitemap-generator", async (orig) => ({
  ...(await orig<typeof import("./sitemap-generator")>()),
  crawlSite,
}));

/**
 * A browser leaves an unticked checkbox out of the form, and
 * FormData.get() then gives null. Backlink discovery refused null, so it
 * said "Invalid input" to everyone who left the box alone.
 */
describe("tools with a checkbox work with it unticked", () => {
  beforeEach(() => crawlSite.mockReset().mockResolvedValue({ pages: [], errors: [] }));

  it("backlink discovery, whose box starts unticked", async () => {
    const { runBacklinkDiscovery } = await import("@/app/tools/backlink-discovery/actions");
    const form = new FormData();
    form.set("targetDomain", "example.com");
    expect((await runBacklinkDiscovery(null, form)).ok).toBe(true);
    expect(discoverBacklinks).toHaveBeenLastCalledWith(
      expect.objectContaining({ skipVerify: false }),
    );
  });

  it("the sitemap generator, which then ignores robots.txt as asked", async () => {
    const { generateSitemap } = await import("@/app/tools/sitemap/actions");
    const form = new FormData();
    form.set("url", "https://example.com");
    form.set("maxPages", "10");
    expect((await generateSitemap(null, form))?.ok).toBe(true);
    expect(crawlSite.mock.lastCall?.[0].respectRobots).toBe(false);

    form.set("respectRobots", "on");
    await generateSitemap(null, form);
    expect(crawlSite.mock.lastCall?.[0].respectRobots).toBe(true);
  });
});
