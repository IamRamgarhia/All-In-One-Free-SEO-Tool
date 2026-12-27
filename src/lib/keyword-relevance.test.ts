import { describe, expect, it } from "vitest";
import { isRelevant, isSentenceFragment, phrasesInProse, wordsOf } from "./keyword-relevance";

const ctx = (words: string, more = {}) => ({ words: new Set(wordsOf(words)), ...more });

/** Every wrong pair below was really returned, on a real site. */
describe("a suggestion about somebody else", () => {
  it.each([
    ["american eagle software", "aeo software", "aeo search optimization software"],
    ["cms to inches", "cms", "open source cms for websites"],
    ["integration by parts", "integrations", "publishing newsletter integrations"],
    ["flat top shop desk", "flatten & deskew", "flatten deskew textile scan"],
    ["arts & culture centre gander tickets", "arts & culture", "magazine arts culture"],
    ["design thinking", "design", "magazine design interiors"],
  ])("%s is not %s", (suggestion, seed, site) => {
    expect(isRelevant(suggestion, seed, ctx(site))).toBe(false);
  });

  it("drops dictionary and job searches for a business", () => {
    const site = ctx("dental implants dentist");
    expect(isRelevant("dental implants meaning in hindi", "dental implants", site)).toBe(false);
    expect(isRelevant("dental implants jobs", "dental implants", site)).toBe(false);
  });
});

describe("a suggestion that fits", () => {
  it.each([
    ["drain cleaning near me", "drain cleaning", "drain cleaning plumber"],
    ["kraft paper tape manufacturers", "kraft paper tapes", "tapes kraft"],
    ["cms software", "cms", "open source cms software"],
    ["zahnarztpraxis berlin mitte", "zahnarztpraxis berlin", "zahnarzt berlin"],
  ])("%s fits %s", (suggestion, seed, site) => {
    expect(isRelevant(suggestion, seed, ctx(site))).toBe(true);
  });

  it("lets a local business have its one-word service", () => {
    expect(isRelevant("dentures near me", "dentures", ctx("dentures", { local: true }))).toBe(true);
    expect(isRelevant("food near me", "food", ctx("food design", { editorial: true }))).toBe(false);
  });

  it("works in Japanese, which has no spaces", () => {
    expect(wordsOf("東京の歯医者").length).toBeGreaterThan(1);
    expect(isRelevant("歯医者 東京 おすすめ", "歯医者 東京", ctx("東京の歯医者"))).toBe(true);
  });
});

describe("phrases in prose", () => {
  it("splits at joining words instead of sliding a window", () => {
    const p = phrasesInProse(
      "Excalidraw is a virtual collaborative whiteboard tool that lets you easily sketch diagrams.",
      new Set(["excalidraw"]),
    );
    expect(p).toEqual(["virtual collaborative whiteboard tool", "sketch diagrams"]);
  });

  it("keeps nouns that only look like adverbs", () => {
    expect(phrasesInProse("Office supply store.")).toContain("office supply store");
  });

  it("knows half a sentence when it sees one", () => {
    for (const s of ["the people's path to", "reliability isn't optional", "where there's work"])
      expect(isSentenceFragment(s), s).toBe(true);
    expect(isSentenceFragment("men's shoes")).toBe(false);
  });
});
