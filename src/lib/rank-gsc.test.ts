import { describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { checkAllRanksAction } from "@/app/keywords/rank-actions";
import { db } from "@/db/client";
import { clients, keywords, keywordRankings } from "@/db/schema";
import { fetchGscPerformance } from "./google-oauth";
import { fetchGscRankSnapshot, mapGscRankRows, rankConfidence, rankKey } from "./rank-gsc";
import { prefetchGscSnapshot, resolveRank } from "./rank-resolve";

vi.mock("./action-guard", () => ({ guardAction: async () => {} }));
vi.mock("./safe-revalidate", () => ({ safeRevalidatePath: vi.fn() }));
vi.mock("./notifier", () => ({ notify: vi.fn() }));
vi.mock("./google-oauth", () => ({ fetchGscPerformance: vi.fn() }));
vi.mock("./serp", () => ({ configuredSerpProviders: async () => [] }));
vi.mock("./rank-checker", () => ({
  checkRank: async () => ({ position: 8, device: "desktop", resultsScanned: 10 }),
  shutdownBrowser: async () => {},
}));

/**
 * The GSC response is positional: `keys` is an array whose meaning comes
 * entirely from the order of `dimensions` in the request. Nothing in the
 * payload names them. So a reordered request, or an off-by-one here,
 * would attribute every ranking to the wrong query — and would do it
 * silently, producing a chart that looks completely normal and is
 * completely wrong.
 *
 * That is the exact failure class this project keeps finding (the DDG
 * fallback that always said "not ranking", the Google positions that
 * counted anchors instead of results). Hence fixtures.
 */

/** Shape of a real searchAnalytics row for dimensions [date, query, device]. */
function row(
  date: string,
  query: string,
  device: string,
  position: number,
  impressions = 100,
  clicks = 5,
) {
  return { keys: [date, query, device], clicks, impressions, position };
}

describe("Search Console rank countries", () => {
  const opts = {
    gscProperty: "sc-domain:example.com",
    domain: "example.com",
    query: "seo tool",
    device: "desktop" as const,
    country: " ru ",
  };

  it("uses the same country for batch and individual checks, including the exact query", async () => {
    const fetch = vi.mocked(fetchGscPerformance);
    fetch.mockReset().mockResolvedValue([
      { ...row("2026-07-28", opts.query, "DESKTOP", 4), ctr: 0.05 },
    ]);
    const snapshot = await prefetchGscSnapshot(opts);
    expect((await resolveRank({ ...opts, snapshot })).position).toBe(4);
    expect((await resolveRank(opts)).position).toBe(4);

    const country = { dimension: "country", expression: "rus" };
    expect(fetch.mock.calls.map(([request]) => request.dimensionFilterGroups)).toEqual([
      [{ filters: [country] }],
      [{ filters: [country, { dimension: "query", operator: "equals", expression: opts.query }] }],
    ]);
  });

  it("stores distinct positions for the same query across countries in one batch", async () => {
    const [client] = await db.insert(clients).values({
      name: "Example", url: "https://example.com", country: "GB", gscProperty: opts.gscProperty,
    }).returning();
    await db.insert(keywords).values(["", "US"].map((country) => ({
      clientId: client.id, query: opts.query, country,
    })));
    vi.mocked(fetchGscPerformance).mockImplementation(async ({ dimensionFilterGroups }) => {
      const country = dimensionFilterGroups?.[0].filters[0].expression;
      const position = country === "gbr" ? 2 : country === "usa" ? 9 : 20;
      return [{ ...row("2026-07-28", opts.query, "DESKTOP", position), ctr: 0.05 }];
    });
    await checkAllRanksAction(client.id);
    const positions = await db
      .select({ country: keywords.country, position: keywordRankings.position })
      .from(keywordRankings)
      .innerJoin(keywords, eq(keywords.id, keywordRankings.keywordId))
      .where(eq(keywords.clientId, client.id))
      .orderBy(keywords.country);
    expect(positions).toEqual([{ country: "", position: 2 }, { country: "US", position: 9 }]);
  });

  it("falls back instead of requesting global positions for an unknown country", async () => {
    vi.mocked(fetchGscPerformance).mockClear();
    const unknown = { ...opts, country: "ZZ" };
    const snapshot = await prefetchGscSnapshot(unknown);
    expect(snapshot).toBeNull();
    expect(await resolveRank({ ...unknown, snapshot })).toMatchObject({
      source: "scrape",
      position: 8,
      gscSkipReason: expect.stringContaining("country"),
    });
    expect(fetchGscPerformance).not.toHaveBeenCalled();
  });

  it("keeps a snapshot global when no country is requested", async () => {
    vi.mocked(fetchGscPerformance).mockResolvedValueOnce([]);
    await fetchGscRankSnapshot({ siteUrl: opts.gscProperty });
    expect(vi.mocked(fetchGscPerformance).mock.lastCall?.[0].dimensionFilterGroups).toBeUndefined();
  });
});

describe("mapGscRankRows", () => {
  it("reads date, query and device from the right positions", () => {
    const { rows } = mapGscRankRows([
      row("2026-07-28", "seo tool", "DESKTOP", 4.2),
    ]);
    const hit = rows.get(rankKey("seo tool", "desktop"));
    expect(hit?.query).toBe("seo tool");
    expect(hit?.dataDate).toBe("2026-07-28");
    expect(hit?.position).toBe(4.2);
  });

  it("keeps the newest day per query, not the first or last row", () => {
    // GSC does not guarantee ordering, so this must not depend on it.
    const { rows } = mapGscRankRows([
      row("2026-07-26", "seo tool", "DESKTOP", 9),
      row("2026-07-28", "seo tool", "DESKTOP", 4),
      row("2026-07-27", "seo tool", "DESKTOP", 6),
    ]);
    const hit = rows.get(rankKey("seo tool", "desktop"));
    expect(hit?.position).toBe(4);
    expect(hit?.dataDate).toBe("2026-07-28");
  });

  it("keeps desktop and mobile apart", () => {
    // They genuinely differ — mobile SERPs inject local packs and AI
    // Overviews higher. Collapsing them would average away the thing
    // the user is tracking.
    const { rows } = mapGscRankRows([
      row("2026-07-28", "seo tool", "DESKTOP", 3),
      row("2026-07-28", "seo tool", "MOBILE", 11),
    ]);
    expect(rows.get(rankKey("seo tool", "desktop"))?.position).toBe(3);
    expect(rows.get(rankKey("seo tool", "mobile"))?.position).toBe(11);
  });

  it("folds tablet into desktop rather than dropping it", () => {
    // Tablet gets the desktop SERP layout, and nobody tracks it
    // separately. Dropping the row would lose a real impression.
    const { rows } = mapGscRankRows([
      row("2026-07-28", "seo tool", "TABLET", 5),
    ]);
    expect(rows.get(rankKey("seo tool", "desktop"))?.position).toBe(5);
  });

  it("reports the latest date across the whole response", () => {
    const { latestDate } = mapGscRankRows([
      row("2026-07-20", "a", "DESKTOP", 1),
      row("2026-07-29", "b", "DESKTOP", 2),
      row("2026-07-25", "c", "DESKTOP", 3),
    ]);
    expect(latestDate).toBe("2026-07-29");
  });

  it("returns nothing rather than guessing when there are no rows", () => {
    // An empty property is a real state — a brand-new site with no
    // impressions yet. It must not look like a failure.
    const { rows, latestDate } = mapGscRankRows([]);
    expect(rows.size).toBe(0);
    expect(latestDate).toBeNull();
  });

  it("skips malformed rows instead of throwing", () => {
    const { rows } = mapGscRankRows([
      { keys: [], clicks: 0, impressions: 0, position: 1 },
      { keys: ["2026-07-28"], clicks: 0, impressions: 0, position: 1 },
      row("2026-07-28", "good", "DESKTOP", 2),
    ]);
    expect(rows.size).toBe(1);
    expect(rows.get(rankKey("good", "desktop"))?.position).toBe(2);
  });

  it("treats a missing device dimension as desktop", () => {
    // Callers that request only [date, query] should still work rather
    // than producing a key nothing can look up.
    const { rows } = mapGscRankRows([
      { keys: ["2026-07-28", "seo tool"], clicks: 1, impressions: 9, position: 7 },
    ]);
    expect(rows.get(rankKey("seo tool", "desktop"))?.position).toBe(7);
  });

  it("does not round the position", () => {
    // Rounding belongs at the display layer. Storing 7 instead of 7.49
    // would make a genuine drift from 7.4 to 7.6 invisible.
    const { rows } = mapGscRankRows([
      row("2026-07-28", "seo tool", "DESKTOP", 7.49),
    ]);
    expect(rows.get(rankKey("seo tool", "desktop"))?.position).toBe(7.49);
  });

  it("carries impressions through, since confidence depends on them", () => {
    const { rows } = mapGscRankRows([
      row("2026-07-28", "seo tool", "DESKTOP", 3, 1234, 56),
    ]);
    const hit = rows.get(rankKey("seo tool", "desktop"));
    expect(hit?.impressions).toBe(1234);
    expect(hit?.clicks).toBe(56);
  });
});

describe("rankKey", () => {
  it("is case- and whitespace-insensitive", () => {
    // The user types "SEO Tool" into the tracker; GSC returns "seo tool".
    // If these didn't match, every keyword would fall back to scraping
    // and the whole feature would appear not to work.
    expect(rankKey("  SEO Tool ", "desktop")).toBe(rankKey("seo tool", "desktop"));
  });

  it("separates devices", () => {
    expect(rankKey("x", "desktop")).not.toBe(rankKey("x", "mobile"));
  });
});

describe("rankConfidence", () => {
  it("calls a well-sampled average high confidence", () => {
    expect(rankConfidence(5000).level).toBe("high");
  });

  it("warns when the sample is thin", () => {
    expect(rankConfidence(40).level).toBe("medium");
    expect(rankConfidence(3).level).toBe("low");
  });

  it("says the actual number, so the user can judge for themselves", () => {
    expect(rankConfidence(7).reason).toContain("7");
    expect(rankConfidence(1).reason).toMatch(/1 impression\b/);
  });

  it("never claims confidence in a zero-impression average", () => {
    expect(rankConfidence(0).level).toBe("low");
  });
});
