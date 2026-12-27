/**
 * Three tools reported a confident result about something never read: a
 * blocked Google page as "no Knowledge Panel", zero AI checks as
 * "complete invisibility", and an unreadable Search Console as zeros.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const page = { html: "", panel: null as unknown, results: false };
vi.mock("./browser-pool", () => ({
  withBrowserPage: async (fn: (p: unknown) => Promise<unknown>) =>
    fn({
      goto: async () => undefined,
      evaluate: async () => page.panel,
      $: async () => (page.results ? {} : null),
      content: async () => page.html,
    }),
}));
const callAI = vi.hoisted(() => vi.fn());
vi.mock("./ai-call", () => ({ callAI }));

import { captureKnowledgePanel } from "./knowledge-panel-monitor";
import { interpretGeoSwot } from "./geo-swot";

const absent = { present: false, sameAs: [], socials: [], facts: [] };

describe("Knowledge Panel", () => {
  beforeEach(() => {
    page.panel = absent;
    page.results = false;
    page.html = "";
  });

  it("is an error, not absent, on a page that is not results", async () => {
    page.html = "<p>Our systems have detected unusual traffic from your computer network.</p>";
    await expect(captureKnowledgePanel("brand")).rejects.toThrow(/Google/);
  });

  it("is absent on a real results page without one", async () => {
    page.results = true;
    expect((await captureKnowledgePanel("brand")).present).toBe(false);
  });
});

describe("GEO SWOT", () => {
  it("says nothing was measured, and does not pay for an AI call to say it", async () => {
    const r = await interpretGeoSwot(
      {
        client: { name: "A", url: "https://a.example" },
        dataPoints: [],
        promptLines: [],
        mentionRate: 0,
        sentimentLabel: "neutral",
        competitorCount: 0,
        checksRun: 0,
        memoryChecks: 12,
      },
      1,
    );
    expect(callAI).not.toHaveBeenCalled();
    expect(r.summary).toMatch(/no AI visibility checks have searched/);
  });
});
