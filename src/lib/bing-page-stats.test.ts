/**
 * Bing sends a page's address in `Query`, not `Page` (issue #70).
 * Shape from Microsoft's GetPageStats reference, which returns QueryStats.
 */
import { describe, expect, it } from "vitest";
import { parseBingPageStats } from "./bing-webmaster";

describe("parseBingPageStats", () => {
  it("reads the page address from Query", () => {
    expect(
      parseBingPageStats([
        {
          Query: "https://example.com/a",
          Clicks: 15,
          Impressions: 100,
          AvgImpressionPosition: 17,
        },
      ]),
    ).toEqual([
      {
        Page: "https://example.com/a",
        Clicks: 15,
        Impressions: 100,
        AvgImpressionPosition: 17,
      },
    ]);
  });

  it("never returns a row without an address, which is what crashed the page", () => {
    const rows = parseBingPageStats([{ Clicks: 1 }, { Query: "" }, { Page: "https://e.com/b" }]);
    expect(rows.map((r) => r.Page)).toEqual(["https://e.com/b"]);
    expect(() => rows[0].AvgImpressionPosition.toFixed(1)).not.toThrow();
  });

  it("treats a null list as no pages", () => {
    expect(parseBingPageStats(null)).toEqual([]);
  });
});
