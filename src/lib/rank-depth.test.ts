/**
 * "Not in the top 100" has to mean 100 results were read.
 *
 * Google serves ten results a page whatever `num` asks for. Local rank and
 * "Where do I rank" each read one page and reported a top 50 or a top 100,
 * so a site at #15 was told it did not rank. These run the real readers
 * against a stand-in Google with a known order.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const google = vi.hoisted(() => ({
  /** One entry per result, in order. */
  results: [] as string[],
  html: "<html>results</html>",
  launchError: null as string | null,
  pagesRead: 0,
}));

vi.mock("./browser-pool", () => ({
  withBrowserContext: async (fn: (c: unknown) => Promise<unknown>) => {
    if (google.launchError) throw new Error(google.launchError);
    let start = 0;
    const pageOf = () => google.results.slice(start, start + 10);
    const page = {
      goto: async (url: string) => {
        google.pagesRead += 1;
        start = Number(new URL(url).searchParams.get("start") ?? 0);
      },
      waitForTimeout: async () => {},
      content: async () => google.html,
      evaluate: async () => false,
      $eval: async () => "",
      $$eval: async (sel: string) =>
        sel.startsWith("div.g")
          ? pageOf().map((url) => ({ title: `Title of ${url}`, url, snippet: null }))
          : pageOf(),
      close: async () => {},
    };
    return fn({ newPage: async () => page });
  },
}));
vi.mock("@/lib/action-guard", () => ({ guardAction: async () => {} }));
vi.mock("@/lib/tool-runs", () => ({ saveToolRun: async () => {} }));
vi.mock("./settings-store", () => ({ getSetting: async () => null }));

import { checkRank } from "@/app/tools/rank-where/actions";
import { checkLocalRank } from "./local-rank";
import { scanSerp } from "./serp-scanner";

const others = (n: number) =>
  Array.from({ length: n }, (_, i) => `https://site${i + 1}.com/page`);
const withMineAt = (pos: number, total = 100) => {
  const r = others(total);
  r[pos - 1] = "https://mine.com/shoes";
  return r;
};
const ask = (topN: number) => {
  const f = new FormData();
  f.set("domain", "mine.com");
  f.set("query", "shoes");
  f.set("topN", String(topN));
  return checkRank(null, f);
};

beforeEach(() => {
  google.results = [];
  google.html = "<html>results</html>";
  google.launchError = null;
  google.pagesRead = 0;
});

describe("where do I rank", () => {
  it("finds a site past page one", async () => {
    google.results = withMineAt(15);
    const r = await ask(100);
    expect(r?.ok && r.result.position).toBe(15);
    expect(r?.ok && r.result.rankingUrl).toBe("https://mine.com/shoes");
  });

  it("claims only the depth it read", async () => {
    google.results = withMineAt(35);
    const r = await ask(20);
    expect(r?.ok && r.result.position).toBeNull();
    expect(r?.ok && r.result.resultsScanned).toBe(20);
  });

  it("reads page one only when asked for ten", async () => {
    google.results = withMineAt(15);
    const r = await ask(10);
    expect(r?.ok && r.result.resultsScanned).toBe(10);
    expect(google.pagesRead).toBe(1);
  });
});

describe("local rank", () => {
  it("counts results, not links, and reads past page one", async () => {
    google.results = withMineAt(12);
    // Sitelinks repeat a result; they must not push positions down.
    google.results.splice(1, 0, "https://site1.com/page#reviews");
    const r = await checkLocalRank({ query: "shoes", city: "Delhi", domain: "mine.com" });
    expect(r.position).toBe(12);
    expect(r.error).toBeUndefined();
  });

  it("reports a missing browser as an error, not as a rank", async () => {
    google.launchError = "The headless browser is downloading now";
    const r = await checkLocalRank({ query: "shoes", city: "Delhi", domain: "mine.com" });
    expect(r).toMatchObject({ position: null, resultsScanned: 0 });
    expect(r.error).toContain("downloading");
  });
});

describe("a results page with nothing readable on it", () => {
  it("is a failed scan", async () => {
    const r = await scanSerp({ query: "shoes" });
    expect(r.ok).toBe(false);
    expect(r.error).toBeTruthy();
  });

  it("unless Google says there are no results", async () => {
    google.html = "<html>Your search did not match any documents.</html>";
    expect((await scanSerp({ query: "zxqv" })).ok).toBe(true);
  });
});
