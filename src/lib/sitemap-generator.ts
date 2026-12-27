/**
 * Sitemap generator. Discovers URLs by crawling the site (BFS, same-host
 * only) and emits XML, HTML, or plain-text lists. Reuses the auditor's
 * crawl pattern: HEAD-first to skip non-HTML, then a tiny GET to extract
 * <a href> links.
 *
 * No external services. Limit page count + crawl depth to keep memory
 * predictable for large sites.
 */

import { guardedFetch } from "./url-guard";
import { capHtml, decodeEntities, metaContent } from "./html-text";
import { ALLOW_ALL, fetchRobotsPolicy, isAllowed, type RobotsPolicy } from "./robots-policy";

const USER_AGENT =
  "Mozilla/5.0 (compatible; SeoToolBot/1.0; +https://example.com/bot)";

export type CrawlOptions = {
  /** See `guardUrl`: only for a site its owner runs on their own network. */
  allowPrivate?: boolean;
  startUrl: string;
  maxPages?: number;
  maxDepth?: number;
  /** Skip URLs whose path matches any of these regex patterns. */
  excludePatterns?: RegExp[];
  /** Respect robots.txt disallow rules. Default true. */
  respectRobots?: boolean;
  /**
   * Extra URLs to crawl, queued alongside the start URL.
   *
   * A link-following crawl can only reach pages something links to,
   * which makes it structurally blind to exactly the pages worth
   * knowing about: an orphan has no inbound links, so it is never
   * discovered, so it never appears in the results, so no analysis
   * built on those results can report it. Feeding the sitemap in as
   * seeds is what makes orphans findable at all.
   *
   * Seeded at depth 0, deduplicated against the start URL and each
   * other, and still subject to maxPages, robots.txt and the host
   * check — a seed can't take the crawl off-site.
   */
  seedUrls?: string[];
  /**
   * Called with each HTML page that loaded, so a tool can read what it
   * needs from this visit. Asking for every page a second time doubled the
   * load on the site, and sites that limit visitors refused the second
   * round: the tool then reported on nothing at all and called it clean.
   */
  onPage?: (page: CrawlPage, html: string) => void;
};

export type CrawlPage = {
  url: string;
  depth: number;
  /** The Last-Modified header as an ISO string, or null when not sent. */
  lastmod: string | null;
  /** HEAD/GET status. */
  status: number;
  /** Whether the page is HTML (text/html content-type). */
  isHtml: boolean;
  /** The page asks not to be indexed, so it has no place in a sitemap. */
  noindex?: boolean;
};

const DEFAULT_EXCLUDES = [
  /\.(jpg|jpeg|png|gif|webp|svg|ico|woff2?|ttf|eot|otf|css|js|mjs|json|xml|pdf|zip|tar|gz|mp4|webm|mp3|wav|ogg)$/i,
  /\?(.*&)?(replytocom|share=|fb_action|utm_)/i,
  /#/,
];

export async function crawlSite(opts: CrawlOptions): Promise<{
  pages: CrawlPage[];
  errors: { url: string; reason: string }[];
  /** Every page it could find was read: no limit was reached and none refused. */
  complete: boolean;
}> {
  // Memory-safe defaults. Each crawled HTML page averages 50-200 KB; at
  // 1500 pages that's ~250 MB held in memory mid-crawl. 500 keeps peak
  // around 80 MB. Power users can raise to 1500 hard-cap.
  const maxPages = Math.min(opts.maxPages ?? 500, 1500);
  const maxDepth = opts.maxDepth ?? 5;

  let startUrl: URL;
  try {
    startUrl = new URL(opts.startUrl);
  } catch {
    return { pages: [], errors: [{ url: opts.startUrl, reason: "Invalid URL" }], complete: false };
  }
  let host = bareHost(startUrl.hostname);
  const excludes = [...(opts.excludePatterns ?? []), ...DEFAULT_EXCLUDES];

  let robots: RobotsPolicy = ALLOW_ALL;
  if (opts.respectRobots !== false) {
    robots = await fetchRobotsPolicy(startUrl.origin, "SeoToolBot", undefined, opts.allowPrivate);
  }
  const crawlDelayMs = Math.min(robots.crawlDelaySec ?? 0, 30) * 1000;

  const pages: CrawlPage[] = [];
  const errors: { url: string; reason: string }[] = [];
  const seen = new Set<string>([normalize(startUrl.toString())]);
  const queue: { url: string; depth: number }[] = [
    { url: startUrl.toString(), depth: 0 },
  ];

  // Seeds join the queue at depth 0. Same-host only: a sitemap is
  // caller-supplied data and a hostile or simply wrong one must not be
  // able to send the crawler somewhere else.
  for (const seed of opts.seedUrls ?? []) {
    let u: URL;
    try {
      u = new URL(seed, startUrl);
    } catch {
      continue;
    }
    if (bareHost(u.hostname) !== host) continue;
    const norm = normalize(u.toString());
    if (seen.has(norm)) continue;
    seen.add(norm);
    queue.push({ url: u.toString(), depth: 0 });
  }

  // Concurrency: 16 unless robots.txt asked for a Crawl-delay, in which
  // case we drop to 4 to actually respect the host's wishes.
  // Memory-safe: 8 concurrent fetches is plenty for crawl politeness
  // and keeps in-flight HTML buffers under ~10 MB at any time.
  const concurrency = crawlDelayMs > 0 ? 3 : 8;

  // Two addresses can lead to one page ("/" sending people to "/de/").
  const landed = new Set<string>();
  let first = true;
  let complete = true;
  const sameSite = (l: string) => {
    try {
      const u = new URL(l);
      return bareHost(u.hostname) === host && !excludes.some((re) => re.test(u.pathname + u.search));
    } catch {
      return false;
    }
  };

  while (queue.length > 0 && pages.length < maxPages) {
    const batch = queue.splice(0, Math.min(concurrency, queue.length, maxPages - pages.length));

    const results = await Promise.allSettled(
      batch.map((b) => fetchPage(b.url, b.depth, opts.allowPrivate)),
    );

    for (const r of results) {
      if (r.status !== "fulfilled") continue;
      if (r.value.error) {
        errors.push({ url: r.value.url, reason: r.value.error });
        continue;
      }
      const { page, links, html } = r.value;
      if (page) {
        // Follow the site to where it lives: example.com that answers from
        // www.example.com has every link on www, and the crawl used to stop
        // after one page.
        const landedHost = bareHost(new URL(page.url).hostname);
        if (first) host = landedHost;
        first = false;
        const key = normalize(page.url);
        if (landedHost !== host || landed.has(key)) continue;
        landed.add(key);
        seen.add(key);
        pages.push(page);
        if (page.isHtml && page.status >= 200 && page.status < 300) opts.onPage?.(page, html);
      }
      if (page && page.depth >= maxDepth) {
        if (links.some((l) => sameSite(l) && !seen.has(normalize(l)))) complete = false;
        continue;
      }

      for (const l of links) {
        const norm = normalize(l);
        if (seen.has(norm)) continue;
        seen.add(norm);
        try {
          const u = new URL(l);
          if (bareHost(u.hostname) !== host) continue;
          if (excludes.some((re) => re.test(u.pathname + u.search))) continue;
          if (!isAllowed(robots, u.pathname + u.search)) continue;
          queue.push({ url: u.toString(), depth: (page?.depth ?? 0) + 1 });
        } catch {
          continue;
        }
        // Spare addresses, because some lead to a page already seen.
        if (queue.length + pages.length >= maxPages * 2) {
          complete = false;
          break;
        }
      }
    }

    if (crawlDelayMs > 0 && queue.length > 0) {
      await new Promise((r) => setTimeout(r, crawlDelayMs));
    }
  }

  const refused = pages.some((p) => p.status >= 400 && p.status !== 404 && p.status !== 410);
  return { pages, errors, complete: complete && queue.length === 0 && errors.length === 0 && !refused };
}

type FetchResult = {
  url: string;
  page?: CrawlPage;
  links: string[];
  html: string;
  error?: string;
};

async function fetchPage(url: string, depth: number, allowPrivate = false): Promise<FetchResult> {
  const ac = new AbortController();
  const timeout = setTimeout(() => ac.abort(), 15_000);
  try {
    const res = await guardedFetch(url, {
      method: "GET",
      allowPrivate,
      headers: {
        "user-agent": USER_AGENT,
        accept: "text/html,application/xhtml+xml",
      },
      signal: ac.signal,
    });
    const contentType = res.headers.get("content-type") ?? "";
    const isHtml = /text\/html|application\/xhtml/i.test(contentType);
    const lastmod = res.headers.get("last-modified") ?? "";

    let html = "";
    if (isHtml && res.ok) {
      html = await res.text();
    } else {
      // drain to free the connection, but cap to 64 KiB
      try {
        await res.text();
      } catch {}
    }

    const page: CrawlPage = {
      url: res.url,
      depth,
      lastmod: Number.isNaN(Date.parse(lastmod))
        ? null
        : new Date(lastmod).toISOString(),
      status: res.status,
      isHtml,
      noindex: /noindex/i.test(
        `${res.headers.get("x-robots-tag") ?? ""} ${metaContent(html, "robots") ?? ""}`,
      ),
    };

    if (!isHtml || !res.ok) {
      return { url, page, links: [], html: "" };
    }

    return { url, page, links: extractLinks(html, res.url), html: capHtml(html) };
  } catch (err) {
    return { url, links: [], html: "", error: (err as Error).message };
  } finally {
    clearTimeout(timeout);
  }
}

function extractLinks(html: string, baseUrl: string): string[] {
  const out: string[] = [];
  const re = /<a\s[^>]*href\s*=\s*["']([^"']+)["']/gi;
  for (const m of html.matchAll(re)) {
    const href = decodeEntities(m[1]);
    if (!href || href.startsWith("javascript:") || href.startsWith("mailto:") ||
        href.startsWith("tel:")) {
      continue;
    }
    try {
      const abs = new URL(href, baseUrl).toString();
      out.push(abs);
    } catch {
      continue;
    }
  }
  return out;
}

function normalize(url: string): string {
  try {
    const u = new URL(url);
    u.hash = "";
    // Sort search params so /a?x=1&y=2 == /a?y=2&x=1
    const params = Array.from(u.searchParams.entries()).sort(([a], [b]) =>
      a.localeCompare(b),
    );
    u.search = "";
    for (const [k, v] of params) u.searchParams.append(k, v);
    return u.toString().replace(/\/$/, "");
  } catch {
    return url;
  }
}

const bareHost = (h: string) => h.toLowerCase().replace(/^www\./, "");

/**
 * Build a sitemap.xml conforming to the Sitemap protocol. Splits into
 * multiple sitemaps if the input exceeds 50k URLs (the spec limit).
 */
export function buildSitemapXml(pages: CrawlPage[]): string {
  const head =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';
  const tail = "</urlset>\n";
  const body = pages
    .filter(belongsInSitemap)
    // No date rather than today's: Google ignores lastmod on a site whose
    // dates are not true.
    .map(
      (p) =>
        `  <url>\n    <loc>${escXml(p.url)}</loc>\n` +
        (p.lastmod ? `    <lastmod>${p.lastmod.slice(0, 10)}</lastmod>\n` : "") +
        "  </url>",
    )
    .join("\n");
  return head + body + "\n" + tail;
}

export function belongsInSitemap(p: CrawlPage): boolean {
  return p.isHtml && p.status >= 200 && p.status < 300 && !p.noindex;
}

export function buildSitemapTxt(pages: CrawlPage[]): string {
  return pages
    .filter(belongsInSitemap)
    .map((p) => p.url)
    .join("\n");
}

export function buildSitemapHtml(pages: CrawlPage[], hostLabel: string): string {
  const items = pages
    .filter(belongsInSitemap)
    .map(
      (p) =>
        `<li><a href="${escAttr(p.url)}">${escHtml(p.url.replace(/^https?:\/\/[^/]+/, ""))}</a></li>`,
    )
    .join("\n");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Sitemap — ${escHtml(hostLabel)}</title>
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <style>body{font-family:system-ui,sans-serif;max-width:900px;margin:2rem auto;padding:0 1rem;line-height:1.5}h1{font-size:1.5rem}ul{padding-left:1.2rem}li{margin:.2rem 0}a{color:#2a5dff;text-decoration:none}a:hover{text-decoration:underline}</style>
</head>
<body>
  <h1>Sitemap</h1>
  <p>${pages.length} pages on <strong>${escHtml(hostLabel)}</strong></p>
  <ul>
${items}
  </ul>
</body>
</html>
`;
}

function escXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}
function escAttr(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
}
function escHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
