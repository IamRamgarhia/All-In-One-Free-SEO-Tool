import { describe, expect, it, vi } from "vitest";
import {
  attr,
  decodeEntities,
  imgTags,
  isArticle,
  jsonLdItems,
  lacksDimensions,
  metaContent,
} from "./html-text";

const fetchMock = vi.hoisted(() => vi.fn());
vi.mock("./url-guard", async (orig) => ({
  ...(await orig<typeof import("./url-guard")>()),
  guardedFetch: fetchMock,
}));

const servePages = (pages: Record<string, string>) => {
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock.mockImplementation(async (url: string) => {
    const body = pages[new URL(url).pathname + new URL(url).search];
    const res = new Response(body ?? "", {
      status: body === undefined ? 404 : 200,
      headers: { "content-type": "text/html" },
    });
    Object.defineProperty(res, "url", { value: url });
    return res;
  });
};

describe("decodeEntities", () => {
  it("reads the apostrophe React writes, in hex, decimal and by name", () => {
    expect(decodeEntities("a&#x27;b&#39;c&apos;d")).toBe("a'b'c'd");
  });
  it("decodes once, so escaped text does not become a tag", () => {
    expect(decodeEntities("&amp;lt;b&amp;gt;")).toBe("&lt;b&gt;");
  });
  it("leaves what it does not know alone", () => {
    expect(decodeEntities("&nope; &#0; a & b")).toBe("&nope; &#0; a & b");
  });
});

describe("attributes", () => {
  it("does not stop at the other kind of quote", () => {
    expect(metaContent(`<meta name="description" content="Don't miss it">`, "description")).toBe(
      "Don't miss it",
    );
  });
  it("finds content written before name", () => {
    expect(metaContent(`<meta content="Hi" name="description"/>`, "description")).toBe("Hi");
  });
  it("does not take a word inside a value for an attribute", () => {
    expect(attr(`<img title="no alt here" src=x.png>`, "alt")).toBeNull();
    expect(attr(`<img data-width="5">`, "width")).toBeNull();
  });
  it("tells empty from absent", () => {
    expect(attr(`<img alt="" src="x">`, "alt")).toBe("");
    expect(attr(`<img alt src="x">`, "alt")).toBe("");
    expect(attr(`<img src="x">`, "alt")).toBeNull();
  });
  it("keeps a > inside a quoted value", () => {
    expect(imgTags(`<img alt="a > b" src="x"><p>`)).toEqual([`<img alt="a > b" src="x">`]);
  });
});

describe("lacksDimensions", () => {
  it("ignores images placed to fill their parent", () => {
    expect(lacksDimensions(`<img data-nimg="fill" src="x">`)).toBe(false);
    expect(lacksDimensions(`<img style="position:absolute;inset:0" src="x">`)).toBe(false);
  });
  it("still reports one that can push the page around", () => {
    expect(lacksDimensions(`<img src="x">`)).toBe(true);
    expect(lacksDimensions(`<img src="x" width="10">`)).toBe(true);
    expect(lacksDimensions(`<img src="x" width="10" height="5">`)).toBe(false);
  });
});

it("reads every item of a @graph, each with the block's @context", () => {
  expect(
    jsonLdItems({ "@context": "https://schema.org", "@graph": [{ "@type": "WebSite" }] }),
  ).toEqual([{ "@context": "https://schema.org", "@type": "WebSite" }]);
  expect(jsonLdItems({ "@type": "Person" })).toEqual([{ "@type": "Person" }]);
});

describe("the tools that read pages through it", () => {
  it("does not call a 157-character description too long", async () => {
    const { checkPage } = await import("./audit");
    const text = "It&#x27;s " + "x".repeat(152);
    const html = `<html lang="en"><head><title>A page with a normal title</title><meta name="description" content="${text}"></head><body><h1>Hi</h1></body></html>`;
    const { findings } = checkPage({
      url: "https://example.com/",
      finalUrl: "https://example.com/",
      status: 200,
      html,
      headers: new Headers(),
    } as never);
    expect(findings.map((f) => f.type).filter((t) => /description/.test(t))).toEqual([]);
  });

  it("leaves a noindex sign-in page and its query variants alone", async () => {
    const { checkPage } = await import("./audit");
    const at = (finalUrl: string) =>
      checkPage({
        url: finalUrl,
        finalUrl,
        status: 200,
        headers: new Headers(),
        html: `<link rel="canonical" href="${finalUrl.split("?")[0]}"><meta name="robots" content="noindex">`,
      } as never).findings.map((f) => f.type);
    expect(at("https://example.com/sign-in?next=%2Fx")).not.toContain("noindex_set");
    expect(at("https://example.com/sign-in?next=%2Fx")).not.toContain("non_self_canonical");
    expect(at("https://example.com/pricing")).toContain("noindex_set");
  });

  it("does not call a valid @graph block an error", async () => {
    servePages({
      "/": `<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"SoftwareApplication","name":"T"}]}</script>`,
    });
    const { validateSchemaFromUrl } = await import("./page-inspectors");
    expect((await validateSchemaFromUrl("https://example.com/")).totalErrors).toBe(0);
  });

  it("builds a sitemap from real addresses, without noindex pages or made-up dates", async () => {
    servePages({
      "/": `<a href="/c?a=1&amp;b=2">c</a><a href="/sign-in">s</a>`,
      "/c?a=1&b=2": "<p>c</p>",
      "/sign-in": `<meta name="robots" content="noindex">`,
    });
    const { buildSitemapXml, crawlSite } = await import("./sitemap-generator");
    const { pages } = await crawlSite({
      startUrl: "https://example.com/",
      maxPages: 10,
      respectRobots: false,
    });
    const xml = buildSitemapXml(pages);
    expect(xml).toContain("https://example.com/c?a=1&amp;b=2</loc>");
    expect(xml).not.toContain("sign-in");
    expect(xml).not.toContain("lastmod");
  });

  it("never redirects an address to itself", async () => {
    const { buildMigrationMap, renderRedirectMap } = await import("./migration-mapper");
    const out = renderRedirectMap(
      buildMigrationMap({
        oldUrls: ["https://a.com/same", "https://a.com/old-page"],
        newUrls: ["https://a.com/same", "https://b.com/old-page"],
      }),
    );
    expect(out.nginx).not.toContain("/same");
    expect(out.nginx).toContain("^/old-page$ https://b.com/old-page");
  });

  it("asks an author only of something someone wrote", () => {
    expect(isArticle("https://example.com/", "<h1>Buy</h1>")).toBe(false);
    expect(isArticle("https://example.com/pricing", "")).toBe(false);
    expect(isArticle("https://example.com/blog/a-post", "")).toBe(true);
    expect(isArticle("https://example.com/x", `{"@type":"BlogPosting"}`)).toBe(true);
  });
});
