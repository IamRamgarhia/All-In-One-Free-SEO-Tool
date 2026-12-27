/**
 * The page tools on pages unlike the ones they were first written against.
 *
 * Every case here gave a confident wrong answer on a real public site in
 * December 2026: another language, another site builder, or a firewall.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  capHtml,
  headingText,
  imageSource,
  namesABusiness,
  schemaTypesOf,
  tidyHtml,
} from "./html-text";
import { countActionLinks, isEnglishPage, openingText, timeToAnswer } from "./page-experience";
import { extractSignals, listMissing, scoreSignals } from "./eeat-audit";
import { extractSocialAndGbp } from "./site-metadata";
import { hiddenFrames, isUnlikelyScriptHost, wordsOnlyIn } from "./wp-hack-scanner";
import { isBroken } from "./broken-links";
import { checkSoft404 } from "./soft-404-catcher";
import { topicTokens } from "./reputation-abuse-risk";
import { isPrivateIp } from "./url-guard";
import { diffSnapshots, snapshotFromHtml } from "./page-monitor";
import { parseHtmlToMarkdown } from "./main-content-extractor";
import { crawlSite } from "./sitemap-generator";
import { simulatePageRank } from "./pagerank";
import { analyseInternalLinks } from "./internal-link-graph";
import { detectFacetTraps } from "./facet-trap";

vi.mock("./url-guard", async (original) => ({
  ...(await original<typeof import("./url-guard")>()),
  guardedFetch: (url: string, init?: RequestInit) => fakeFetch(url, init),
}));

/** A small website, served from memory. */
let site: Record<string, string | { status?: number; to?: string; body?: string }> = {};
let asked: string[] = [];
async function fakeFetch(url: string, _init?: RequestInit): Promise<Response> {
  asked.push(url);
  const hit = site[url] ?? { status: 404, body: "" };
  const page = typeof hit === "string" ? { body: hit } : hit;
  if (page.to) return fakeFetch(page.to);
  const res = new Response(page.body ?? "", {
    status: page.status ?? 200,
    headers: { "content-type": "text/html" },
  });
  Object.defineProperty(res, "url", { value: url });
  return res;
}
afterEach(() => {
  site = {};
  asked = [];
});

describe("reading the page", () => {
  it("puts attributes in one order and keeps an apostrophe in the text", () => {
    const html = tidyHtml(`<meta content="Rosie's cakes" property="og:title">`);
    expect(html).toMatch(/<meta property="og:title" content="Rosie&#39;s cakes"/);
  });

  it("drops code before content when a page is too big", () => {
    const html = `<style>${"a{}".repeat(5000)}</style><script type="application/ld+json">{"@type":"Hotel"}</script><a href="/rooms">Rooms</a>`;
    const cut = capHtml(html, 1000);
    expect(cut).toContain('href="/rooms"');
    expect(cut).toContain('"Hotel"');
  });

  it("finds an image a script loads later", () => {
    expect(imageSource(`<img src="data:image/gif;base64,R0" data-src="/a.jpg">`)).toEqual({ src: "/a.jpg", lazy: true });
    expect(imageSource(`<img src="/b.jpg">`)).toEqual({ src: "/b.jpg", lazy: false });
    expect(imageSource(`<img src="data:image/gif;base64,R0">`)).toBeNull();
  });

  it("reads a logo heading by its alt text", () => {
    expect(headingText(`<h1><a href="/"><img src="l.svg" alt="Smashing Magazine"></a></h1>`)).toBe("Smashing Magazine");
  });

  it("knows a plumber is a business", () => {
    const types = schemaTypesOf(`{"@type":["Plumber","LocalBusiness"]} {"@type":"https://schema.org/WebSite"}`);
    expect(types).toEqual(["Plumber", "LocalBusiness", "WebSite"]);
    expect(namesABusiness(["Plumber"])).toBe(true);
    expect(namesABusiness(["WebSite", "BreadcrumbList"])).toBe(false);
  });

  it("keeps a page that is wrapped in one form, as ASP.NET does", () => {
    const { markdown } = parseHtmlToMarkdown(`<form><h1>Roofing</h1><p>We repair roofs in Leeds.</p></form>`);
    expect(markdown).toContain("We repair roofs in Leeds.");
  });
});

describe("page experience in any language", () => {
  const ja = `<html lang="ja"><body><h1>京都新聞</h1><p>京都と滋賀の最新ニュースを毎日お届けする新聞社の公式サイトです。購読もできます。</p><a class="btn" href="/s">購読する</a></body></html>`;

  it("sees a button whose words are not English", () => {
    expect(countActionLinks(ja)).toBe(1);
  });
  it("does not mark an answer it cannot read", () => {
    expect(isEnglishPage(ja)).toBe(false);
    expect(timeToAnswer(ja, "https://example.jp/news/1", "informational").score).toBeNull();
  });
  it("reads the text under the heading, not the menu", () => {
    const html = `<html lang="en"><body><nav>Home Shop About us and more of the menu</nav><h1>Hreflang</h1><div>Hreflang is a tag that tells Google which language a page is for.</div></body></html>`;
    expect(openingText(html)).toMatch(/^Hreflang is a tag/);
    expect(timeToAnswer(html, "https://example.com/blog/hreflang", "informational").score).toBe(70);
  });
});

describe("trust signals", () => {
  const home = `<html lang="de"><body><h1>Zahnarzt</h1><a href="/ueber-uns">Über uns</a><a href="/kontakt">Kontakt</a><a href="/datenschutz">Datenschutz</a><script type="application/ld+json">{"@type":"Dentist"}</script></body></html>`;

  it("finds the German about, contact and privacy pages", () => {
    const s = extractSignals(home, "https://zahnarzt.example/");
    expect([s.hasAboutLink, s.hasContactLink, s.hasPrivacyLink, s.hasOrganizationSchema]).toEqual([true, true, true, true]);
  });
  it("does not ask a home page for an author", () => {
    const s = extractSignals(home, "https://zahnarzt.example/");
    expect(listMissing(s).join(" ")).not.toMatch(/byline|published|Article/i);
    expect(scoreSignals(s)).toMatchObject({ authority: 25, trust: 25, expertise: null });
  });
  it("still asks an article for one", () => {
    const s = extractSignals(`<h1>Post</h1>`, "https://example.com/blog/post");
    expect(listMissing(s).join(" ")).toMatch(/byline/i);
    expect(scoreSignals(s).expertise).toBe(0);
  });
});

describe("company profiles", () => {
  it("does not take an author's LinkedIn for the company's", () => {
    const html = `<a href="https://www.linkedin.com/in/megan-chan2">Megan</a>`;
    expect(extractSocialAndGbp(html, "Smashing Magazine smashingmagazine.com").socialLinks).toEqual({});
  });
  it("keeps it on that person's own site", () => {
    const html = `<a href="https://www.linkedin.com/in/jane-doe-4a1b">Me</a>`;
    expect(extractSocialAndGbp(html, "Jane Doe janedoe.com").socialLinks.linkedin).toContain("jane-doe");
  });
});

describe("hack signs", () => {
  it("leaves out the frame Google Tag Manager puts on most sites", () => {
    const gtm = `<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-X" height="0" width="0" style="display:none"></iframe></noscript>`;
    expect(hiddenFrames(gtm, "example.com")).toEqual([]);
    expect(hiddenFrames(`<iframe src="https://evil.example.net/x" width="0">`, "example.com")).toEqual(["https://evil.example.net/x"]);
  });
  it("does not call a smaller page with the same words cloaking", () => {
    const words = Array.from({ length: 120 }, (_, i) => `word${String.fromCharCode(97 + (i % 26), 97 + Math.floor(i / 26))}`).join(" ");
    expect(wordsOnlyIn(`<p>${words}</p>`, `<script>${"x".repeat(200_000)}</script><p>${words}</p>`)).toEqual([]);
    const spam = Array.from({ length: 120 }, (_, i) => `spam${String.fromCharCode(97 + (i % 26), 97 + Math.floor(i / 26))}`).join(" ");
    expect(wordsOnlyIn(`<p>${words} ${spam}</p>`, `<p>${words}</p>`).length).toBeGreaterThan(40);
  });
  it("accepts a .ru script on a Russian site", () => {
    expect(isUnlikelyScriptHost("https://cdn.shop.ru/a.js", "example.com", `<html lang="ru">`)).toBe(false);
    expect(isUnlikelyScriptHost("https://cdn.shop.ru/a.js", "example.com", `<html lang="en">`)).toBe(true);
  });
});

describe("verdicts", () => {
  it("separates a broken link from a site that refused the check", () => {
    expect(isBroken({ status: 404, ok: false })).toBe(true);
    expect(isBroken({ status: 0, ok: false, error: "getaddrinfo ENOTFOUND x.example" })).toBe(true);
    for (const status of [401, 403, 429, 503]) expect(isBroken({ status, ok: false })).toBe(false);
    expect(isBroken({ status: 0, ok: false, error: "No answer within 8 seconds." })).toBe(false);
  });
  it("reads a missing page in German and leaves a post about errors alone", () => {
    expect(checkSoft404("https://a.example/x", 200, `<title>Seite nicht gefunden</title>`)?.reason).toBe("404-title-pattern");
    const post = `<title>Common Excel errors and how to fix them</title><h1>Errors</h1><p>${"word ".repeat(400)} page not found</p>`;
    expect(checkSoft404("https://a.example/blog/excel", 200, post)).toBeNull();
  });
  it("splits Japanese into words", () => {
    expect(topicTokens("京都の天気予報とニュース").length).toBeGreaterThan(2);
  });
  it("can read sites on WordPress.com, and still refuses private addresses", () => {
    expect(isPrivateIp("192.0.78.140")).toBe(false);
    for (const ip of ["192.0.0.1", "192.0.2.5", "192.168.1.1", "10.0.0.1", "127.0.0.1", "169.254.169.254"]) {
      expect(isPrivateIp(ip)).toBe(true);
    }
  });
  it("does not report a change when only the spelling of a character moved", () => {
    const next = snapshotFromHtml(`<title>You&rsquo;re here</title><h1>Hi</h1>`, 200);
    expect(next.title).toBe("You’re here");
    const stored = { ...next, title: "You&rsquo;re here" };
    expect(diffSnapshots(stored, next)).toEqual([]);
  });
});

describe("walking a site", () => {
  const page = (title: string, ...links: string[]) =>
    `<title>${title}</title><body><h1>${title}</h1>${links.map((l) => `<a href="${l}">x</a>`).join("")}</body>`;

  it("follows a site that answers from www, once per page, within the limit", async () => {
    site = {
      "https://shop.example/": { to: "https://www.shop.example/" },
      "https://www.shop.example/": page("Home", "https://www.shop.example/a", "/b", "/c"),
      "https://www.shop.example/a": page("A"),
      "https://www.shop.example/b": { to: "https://www.shop.example/" },
      "https://www.shop.example/c": page("C"),
    };
    const r = await crawlSite({ startUrl: "https://shop.example/" });
    expect(r.pages.map((p) => p.url).sort()).toEqual([
      "https://www.shop.example/",
      "https://www.shop.example/a",
      "https://www.shop.example/c",
    ]);
    expect(r.complete).toBe(true);
    const short = await crawlSite({ startUrl: "https://shop.example/", maxPages: 2 });
    expect(short.pages).toHaveLength(2);
    expect(short.complete).toBe(false);
  });

  it("asks for each page once when ranking them", async () => {
    site = { "https://a.example/": page("Home", "/x"), "https://a.example/x": page("X", "/") };
    const r = await simulatePageRank({ startUrl: "https://a.example/" });
    expect(r.ok && r.totalLinks).toBe(2);
    expect(asked.filter((u) => u === "https://a.example/x")).toHaveLength(1);
  });

  it("says so when it found no links, instead of ranking every page first", async () => {
    site = { "https://a.example/": page("Home") + `<a href="/x"></a>`, "https://a.example/x": page("X") };
    site["https://a.example/"] = page("Home", "/x");
    const linked = await simulatePageRank({ startUrl: "https://a.example/" });
    expect(linked.ok).toBe(true);
    site = {};
    expect((await simulatePageRank({ startUrl: "https://a.example/" })).ok).toBe(false);
  });

  it("does not call a page an orphan because of a slash", async () => {
    site = {
      "https://a.example/": page("Home", "/plumbing", "/drains/"),
      "https://a.example/plumbing": { to: "https://a.example/plumbing/" },
      "https://a.example/plumbing/": page("Plumbing"),
      "https://a.example/drains/": page("Drains"),
    };
    const r = await analyseInternalLinks({ startUrl: "https://a.example/" });
    expect(r.orphans).toEqual([]);
    expect(r.complete).toBe(true);
  });

  it("finds a filter trap beyond the home page, unless robots.txt blocks it", async () => {
    const colours = ["red", "blue", "green", "black", "white", "pink", "grey", "gold"];
    site = {
      "https://a.example/": page("Home", "/shoes"),
      "https://a.example/shoes": page("Shoes", ...colours.map((c) => `/shoes?color=${c}`)),
      ...Object.fromEntries(colours.map((c) => [`https://a.example/shoes?color=${c}`, page(c)])),
    };
    const open = await detectFacetTraps("https://a.example/");
    expect(open.overall).toBe("high");
    expect(open.groups[0].count).toBe(8);
    site["https://a.example/robots.txt"] = "User-agent: *\nDisallow: /*?color=";
    expect((await detectFacetTraps("https://a.example/")).overall).toBe("low");
  });
});
