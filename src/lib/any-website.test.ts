/**
 * The audit and the site reader, on the kinds of site people really have.
 *
 * Each case is a wrong statement the app made about a real public site
 * when nineteen unrelated ones were tried on 27 Dec 2026.
 */
import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { checkPage, runAudit } from "./audit";
import { displayLength, insecureResources, quoteAttributes, wordCountOf } from "./html-text";
import { businessName } from "./site-metadata";
import { brandFilterFor, normaliseTerm } from "./site-vocabulary";
import { discoverKeywords } from "./auto-keywords";

const servers: Server[] = [];
async function site(handler: RequestListener): Promise<string> {
  const s = createServer(handler);
  servers.push(s);
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
}
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});

const typesOf = (html: string, url = "https://x.com/a") =>
  checkPage({
    url, finalUrl: url, status: 200, html: quoteAttributes(html),
    headers: new Headers(), responseTimeMs: 10, redirectHops: 0,
  }).findings.map((f) => f.type);

describe("minified HTML with no quotes", () => {
  const html =
    "<!doctype html><html lang=en><head><title>A perfectly good title</title>" +
    "<link rel=canonical href=https://x.com/a><link rel=icon href=/f.ico>" +
    "<meta name=viewport content=width=device-width></head><body><h1>Hi</h1></body></html>";
  it("is not told it lacks what it has", () => {
    const t = typesOf(html);
    for (const no of ["missing_lang", "missing_canonical", "missing_favicon", "missing_viewport"])
      expect(t).not.toContain(no);
  });
  it("leaves scripts, comments and quoted values alone", () => {
    const s = `<script>if (a<b) x=1</script><!-- <a href=x> --><a title="k=v" href='y'>z</a>`;
    expect(quoteAttributes(s)).toBe(s);
  });
});

describe("mixed content", () => {
  it("is what the browser loads, not what the page links to", () => {
    expect(
      insecureResources(
        `<link rel="profile" href="http://gmpg.org/xfn/11"><a href="http://old.com">x</a>` +
          `<script>var s = '<img src="http://a.com/i.png">'</script>`,
      ),
    ).toEqual([]);
    expect(insecureResources(`<img src="http://a.com/i.png">`)).toHaveLength(1);
  });
});

describe("articles", () => {
  it("a shop's product cards are not anonymous articles", () => {
    expect(typesOf("<article>Shoe</article><article>Hat</article>")).not.toContain("article_missing_author");
  });
  it("a blog post with no author still is one", () => {
    expect(typesOf("<article>Post</article>", "https://x.com/blog/post")).toContain("article_missing_author");
  });
});

describe("languages without spaces", () => {
  it("counts words and width properly", () => {
    expect(wordCountOf("東京の歯医者です。".repeat(60))).toBeGreaterThan(200);
    expect(wordCountOf("three little words")).toBe(3);
    expect(displayLength("京都新聞")).toBe(8);
  });
  it("names things on a site with no Latin letters", () => {
    const brand = brandFilterFor("الجزيرة نت", "https://www.aljazeera.net");
    expect(normaliseTerm("اقتصاد", brand)).toBe("اقتصاد");
    expect(normaliseTerm("Économie", brand)).toBe("économie");
  });
});

describe("what the business is called", () => {
  it.each([
    ["AI Powered GST Accounting Software for India | Zoho Books", "https://www.zoho.com/in/books/", "Zoho Books"],
    ["Webflow: The agentic web platform", "https://webflow.com/", "Webflow"],
    ["Front Page — Free Software Foundation", "https://www.fsf.org/", "Free Software Foundation"],
    ["All products | Books to Scrape - Sandbox", "https://books.toscrape.com/", "Books to Scrape"],
    ["Emergency Plumber in Leeds, Open 24 Hours a Day", "https://www.smith-plumbing.co.uk/", "Smithplumbing"],
  ])("%s", (title, url, name) => {
    expect(businessName(`<title>${title}</title>`, url)).toBe(name);
  });
});

describe("a crawl", () => {
  const page = (title: string, links: string[] = []) =>
    `<html lang="en"><head><title>${title} is the title</title></head><body><h1>${title}</h1>` +
    links.map((l) => `<a href="${l}">${l}</a>`).join("") + "</body></html>";
  const send = (res: Parameters<RequestListener>[1], status: number, body: string, type = "text/html") => {
    res.writeHead(status, { "content-type": type });
    res.end(body);
  };

  it("follows the menu before a long sitemap", async () => {
    const seen: string[] = [];
    const base = await site((req, res) => {
      const p = req.url ?? "/";
      if (p === "/sitemap.xml")
        return send(res, 200, `<urlset>${Array.from({ length: 300 }, (_, i) => `<url><loc>http://${req.headers.host}/old-${i}</loc></url>`).join("")}</urlset>`, "text/xml");
      if (p === "/robots.txt") return send(res, 404, "");
      if (req.method === "GET") seen.push(p);
      send(res, 200, page(p, p === "/" ? ["/services", "/prices"] : []));
    });
    const r = await runAudit(base, { maxPages: 6, allowPrivateHosts: true });
    expect(seen).toContain("/services");
    expect(seen).toContain("/prices");
    // 6 pages of 300 cannot show that a page is linked from nowhere.
    expect(r.findings.map((f) => f.type)).not.toContain("orphan_pages");
  }, 30_000);

  it("does not call a refusal a broken page", async () => {
    const base = await site((req, res) => {
      const p = req.url ?? "/";
      if (p === "/robots.txt" || p === "/") return send(res, 200, p === "/" ? page("Home", ["/a", "/b"]) : "User-agent: *\nAllow: /");
      send(res, 429, "slow down");
    });
    const r = await runAudit(base, { maxPages: 5, allowPrivateHosts: true });
    const t = r.findings.map((f) => f.type);
    expect(t).toContain("crawler_refused");
    for (const no of ["bad_status", "broken_link", "missing_sitemap"]) expect(t).not.toContain(no);
    expect(r.pagesCrawled).toBe(1);
  }, 30_000);

  it("does not audit where a link forwards to somebody else", async () => {
    const base = await site((req, res) => {
      const p = req.url ?? "/";
      if (p === "/") return send(res, 200, page("Home", ["/chat"]) + '<script>var t = \'<a href="/i < n">x</a>\'</script><a :href="n < 2 ? 1 : 3">y</a>');
      if (p === "/chat") { res.writeHead(302, { location: base.replace("127.0.0.1", "localhost") + "/theirs" }); return res.end(); }
      if (p === "/robots.txt") return send(res, 200, "Sitemap: /s.xml");
      send(res, p === "/theirs" ? 200 : 404, page("Theirs"));
    });
    const r = await runAudit(base, { maxPages: 5, allowPrivateHosts: true });
    expect(r.pagesCrawled).toBe(1);
    const t = r.findings.map((f) => f.type);
    expect(t).not.toContain("broken_link");
    expect(t).not.toContain("invalid_robots_txt");
  }, 30_000);

  it("asks again before calling a link dead", async () => {
    const base = await site((req, res) => {
      const p = req.url ?? "/";
      if (p === "/") return send(res, 200, page("Home", ["/head-hater", "/gone"]));
      if (p === "/head-hater" && req.method === "GET") return send(res, 200, page("Fine"));
      send(res, 404, "no");
    });
    const r = await runAudit(base, { maxPages: 1, maxDepth: 0, allowPrivateHosts: true });
    const broken = r.findings.filter((f) => f.type === "broken_link").map((f) => f.message).join();
    expect(broken).toContain("/gone");
    expect(broken).not.toContain("/head-hater");
  }, 30_000);
});

describe("when nothing says what the business does", () => {
  it("offers no keywords rather than the brand name's", async () => {
    const r = await discoverKeywords({
      clientName: "Dice Codes", domain: "dicecodes.com", country: "US", readSite: false,
    });
    expect(r.keywords).toEqual([]);
    expect(r.seedsUsed).toEqual([]);
    expect(r.siteRead.note).toMatch(/what it offers/);
  });
});
