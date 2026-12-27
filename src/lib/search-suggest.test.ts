import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetSuggestions, suggest } from "./search-suggest";
import { researchKeywords } from "./keyword-research";

/**
 * Google refused this computer on 27 Dec 2026 after about twenty client
 * setups of 700 requests each, and every screen said "0 found".
 */
const asked: string[] = [];
let google = 200;
let bing = 200;

beforeEach(() => {
  resetSuggestions();
  asked.length = 0;
  google = 200;
  bing = 200;
  vi.stubGlobal("fetch", async (input: string) => {
    const url = new URL(String(input));
    asked.push(url.hostname);
    const status = url.hostname.includes("google") ? google : bing;
    const q = url.searchParams.get("q") ?? url.searchParams.get("query") ?? "";
    return new Response(JSON.stringify([q, [`${q} one`, `${q} two`]]), { status });
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("search suggestions", () => {
  it("asks once and remembers", async () => {
    await suggest("drain cleaning", "US");
    await suggest("Drain cleaning ", "US");
    expect(asked).toHaveLength(1);
  });

  it("stops asking Google once refused, and uses Bing", async () => {
    google = 403;
    expect((await suggest("drain cleaning", "US")).from).toBe("bing");
    expect((await suggest("water heaters", "US")).from).toBe("bing");
    expect(asked.filter((h) => h.includes("google"))).toHaveLength(1);
  });

  it("says nobody answered, and does not remember that as an answer", async () => {
    google = 429;
    bing = 500;
    expect(await suggest("drain cleaning", "US")).toEqual({ suggestions: [], from: null });
    bing = 200;
    expect((await suggest("drain cleaning", "US")).from).toBe("bing");
  });

  it("tells keyword research apart: refused is not none", async () => {
    google = 429;
    bing = 429;
    const r = await researchKeywords("drain cleaning", { withVolume: false });
    expect(r.suggestions).toEqual([]);
    expect(r.suggestionsFrom).toBeNull();
  });

  it("keeps one seed of client setup to a handful of requests", async () => {
    await researchKeywords("drain cleaning", { mode: "focused", withVolume: false });
    expect(asked.length).toBeLessThanOrEqual(8);
  });
});
