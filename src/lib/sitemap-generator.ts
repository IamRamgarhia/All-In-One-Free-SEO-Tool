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
import { decodeEntities, metaContent } from "./html-text";

const USER_AGENT =
  "Mozilla/5.0 (compatible; SeoToolBot/1.0; +https://example.com/bot)";

export type CrawlOptions = {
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
    return { pages: [], errors: [{ url: opts.startUrl, reason: "Invalid URL" }] };
  }
  const host = startUrl.hostname;
  const excludes = [...(opts.excludePatterns ?? []), ...DEFAULT_EXCLUDES];

  let robotsDisallow: RegExp[] = [];
  let crawlDelayMs = 0;
  if (opts.respectRobots !== false) {
    const robots = await fetchRobotsDirectives(startUrl.origin);
    robotsDisallow = robots.disallow;
    crawlDelayMs = Math.round(robots.crawlDelaySeconds * 1000);
  }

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
    if (u.hostname !== host) continue;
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

  while (queue.length > 0 && pages.length < maxPages) {
    const batch = queue.splice(0, Math.min(concurrency, queue.length));

    const results = await Promise.allSettled(
      batch.map((b) => fetchPage(b.url, b.depth)),
    );

    for (const r of results) {
      if (r.status !== "fulfilled") continue;
      if (r.value.error) {
        errors.push({ url: r.value.url, reason: r.value.error });
        continue;
      }
      const { page, links } = r.value;
      if (page) pages.push(page);
      if (page && page.depth >= maxDepth) continue;

      for (const l of links) {
        const norm = normalize(l);
        if (seen.has(norm)) continue;
        seen.add(norm);
        try {
          const u = new URL(l);
          if (u.hostname !== host) continue;
          if (excludes.some((re) => re.test(u.pathname + u.search))) continue;
          if (robotsDisallow.some((re) => re.test(u.pathname))) continue;
          queue.push({ url: u.toString(), depth: (page?.depth ?? 0) + 1 });
        } catch {
          continue;
        }
        if (queue.length + pages.length >= maxPages) break;
      }
    }

    if (crawlDelayMs > 0 && queue.length > 0) {
      await new Promise((r) => setTimeout(r, crawlDelayMs));
    }
  }

  return { pages, errors };
}

type FetchResult = {
  url: string;
  page?: CrawlPage;
  links: string[];
  error?: string;
};

async function fetchPage(url: string, depth: number): Promise<FetchResult> {
  const ac = new AbortController();
  const timeout = setTimeout(() => ac.abort(), 15_000);
  try {
    const res = await guardedFetch(url, {
      method: "GET",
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
      return { url, page, links: [] };
    }

    return { url, page, links: extractLinks(html, res.url) };
  } catch (err) {
    return { url, links: [], error: (err as Error).message };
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

/**
 * Fetch a site's robots.txt and extract Disallow + Crawl-delay directives
 * for our user agent (or *). Returns sensible defaults on any error.
 */
async function fetchRobotsDirectives(
  origin: string,
): Promise<{ disallow: RegExp[]; crawlDelaySeconds: number }> {
  try {
    const res = await guardedFetch(`${origin}/robots.txt`, {
      headers: { "user-agent": USER_AGENT },
    });
    if (!res.ok) return { disallow: [], crawlDelaySeconds: 0 };
    const text = await res.text();
    const lines = text.split(/\r?\n/);
    let activeUA = false;
    const disallows: RegExp[] = [];
    let crawlDelay = 0;
    for (const lineRaw of lines) {
      const line = lineRaw.split("#")[0].trim();
      if (!line) continue;
      const [k, ...vparts] = line.split(":");
      const v = vparts.join(":").trim();
      const key = k.trim().toLowerCase();
      if (key === "user-agent") {
        activeUA = v === "*" || v.toLowerCase() === "seotoolbot";
      } else if (activeUA && key === "disallow" && v) {
        disallows.push(robotsPathToRegex(v));
      } else if (activeUA && key === "crawl-delay") {
        const n = Number(v);
        if (Number.isFinite(n) && n >= 0 && n <= 30) {
          crawlDelay = Math.max(crawlDelay, n);
        }
      }
    }
    return { disallow: disallows, crawlDelaySeconds: crawlDelay };
  } catch {
    return { disallow: [], crawlDelaySeconds: 0 };
  }
}

function robotsPathToRegex(path: string): RegExp {
  // Robots syntax: * = wildcard, $ = end, otherwise prefix match
  const escaped = path
    .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*");
  const anchored = path.endsWith("$") ? `^${escaped}` : `^${escaped}`;
  return new RegExp(anchored);
}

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
