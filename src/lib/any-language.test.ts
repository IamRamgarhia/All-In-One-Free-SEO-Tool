import { describe, expect, it } from "vitest";
import { computeDelta } from "./competitor-monitor";
import { listedIn } from "./competitor-playbook";
import { gradeAgainstCorpus, tokenize } from "./content-grader";
import { clusterKeywords } from "./keyword-cluster";
import { meaningfulWords, phrasePattern } from "./keyword-relevance";
import { aggregateKeywords } from "./youtube-research";

/** These read English letters only, and gave other languages empty answers. */
describe("tools read every language", () => {
  it("finds the words that matter", () => {
    expect(meaningfulWords("Die Größe der Räume")).toEqual(["größe", "räume"]);
    expect(meaningfulWords("Доставка цветов")).toEqual(["доставка", "цветов"]);
    expect(meaningfulWords("京都の天気予報")).toEqual(expect.arrayContaining(["京都", "天気"]));
    expect(tokenize("the running shoes and the socks")).toEqual(["running", "shoes", "socks"]);
  });

  it("matches a phrase as whole words", () => {
    expect(phrasePattern("天気").test("今日の天気予報")).toBe(true);
    expect(phrasePattern("café").test("Un café, merci")).toBe(true);
    expect(phrasePattern("art").test("start here")).toBe(false);
    expect(phrasePattern("rs").test("ärs")).toBe(false);
    expect(phrasePattern("web design").test("Web  design studio")).toBe(true);
    expect(phrasePattern("c++ (free) a/b").test("learn C++ (free) A/B now")).toBe(true);
  });

  it("groups keywords", () => {
    const q = ["купить велосипед", "велосипед детский", "погода"].map((query, id) => ({ id, query }));
    const { clusters, ungrouped } = clusterKeywords(q);
    expect(clusters.map((c) => [c.topic, c.keywords.length])).toEqual([["велосипед", 2]]);
    expect(ungrouped).toHaveLength(1);
  });

  it("counts video title phrases", () => {
    const video = { title: "Как выбрать велосипед", tags: [] as string[] };
    const got = aggregateKeywords([video, video] as unknown as Parameters<typeof aggregateKeywords>[0]);
    expect(got.map((p) => p.phrase)).toContain("выбрать велосипед");
  });

  it("scores a draft on its real length", () => {
    const g = gradeAgainstCorpus({
      content: "Доставка цветов по городу и в офис",
      targetKeyword: "доставка цветов",
      insights: {
        corpusSize: 3, medianWordCount: 7, wordCounts: [7], avgKeywordDensityPct: 0,
        topTerms: [{ term: "городу", weight: 1, corpusFreq: 3 }], recurringHeadings: [], sources: [],
      },
    });
    expect(g.wordCount).toBe(7);
    expect(g.presentTerms).toEqual(["городу"]);
  });
});

describe("a directory listing", () => {
  const row = (url: string, snippet = "") => ({ url, title: "", snippet });
  it("needs a result on the directory that names the site", () => {
    expect(listedIn([row("https://www.yelp.com/biz/acme", "acme.com")], "yelp.com", "acme.com")).toBe(true);
    expect(listedIn([row("https://www.yelp.com/search")], "yelp.com", "acme.com")).toBe("unknown");
    expect(listedIn([row("https://acme.com/")], "yelp.com", "acme.com")).toBe(false);
  });
});

describe("the competitor monitor", () => {
  const seen = (backlinkDomains: string[] | null) => ({ silos: [], schemaTypes: [], backlinkDomains });
  it("does not call links new after a search that failed", () => {
    expect(computeDelta(seen(null), seen(["a.com"])).summary).toBe("");
    expect(computeDelta(seen(["a.com"]), seen(null)).summary).toBe("");
    expect(computeDelta(seen(["a.com"]), seen(["a.com", "b.com"])).summary).toContain("1 new mention");
  });
});
