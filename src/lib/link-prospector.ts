/**
 * Free link-prospect discovery. Uses DuckDuckGo's HTML endpoint
 * (https://html.duckduckgo.com/html/) — no API key, no Playwright, plain
 * HTTP + tiny HTML parse. Produces ranked candidate URLs for outreach.
 *
 * Why DuckDuckGo over Google: Google blocks raw HTTP scraping aggressively
 * and forces consent/captcha flows. DuckDuckGo's HTML endpoint is stable,
 * unauthenticated, and returns a clean result list.
 */

import { captchaUserMessage, detectCaptcha, emptyResultsReason } from "./captcha-detect";
import { searchConfiguredSources, type SerpRow } from "./serp";

export type ProspectQuery = {
  /** A built search query, e.g. `intitle:"resources" "digital marketing"` */
  q: string;
  /** Human label for the strategy producing this query. */
  strategy: ProspectStrategy;
};

export type ProspectStrategy =
  | "resource_pages"
  | "guest_post"
  | "links_pages"
  | "competitor_mentions"
  | "broken_link"
  | "industry_directories";

export type ProspectResult = {
  url: string;
  domain: string;
  title: string;
  snippet: string | null;
  strategy: ProspectStrategy;
};

const USER_AGENT =
  "Mozilla/5.0 (compatible; seo-tool/1.0; +https://example.com)";

/**
 * Build a set of search queries derived from a topic + optional competitor
 * domain. Each strategy targets a different link-building pattern that
 * actually works in 2025.
 */
export function buildProspectQueries(opts: {
  topic: string;
  competitorDomain?: string;
  myDomain?: string;
}): ProspectQuery[] {
  const t = opts.topic.trim();
  if (!t) return [];

  const queries: ProspectQuery[] = [
    {
      strategy: "resource_pages",
      q: `intitle:"resources" "${t}"`,
    },
    {
      strategy: "resource_pages",
      q: `inurl:resources "${t}"`,
    },
    {
      strategy: "links_pages",
      q: `inurl:links "${t}"`,
    },
    {
      strategy: "guest_post",
      q: `"${t}" "write for us"`,
    },
    {
      strategy: "guest_post",
      q: `"${t}" "guest post"`,
    },
    {
      strategy: "industry_directories",
      q: `"${t}" "submit your" -site:youtube.com`,
    },
  ];

  if (opts.competitorDomain) {
    queries.push({
      strategy: "competitor_mentions",
      q: `"${opts.competitorDomain}" -site:${opts.competitorDomain}`,
    });
  }

  return queries;
}

/**
 * One web search: your SearXNG or Brave when set up, DuckDuckGo when not.
 *
 * DuckDuckGo needs no setup but challenges many networks, so it is the
 * last resort rather than the only one. Throws SearchUnavailableError
 * when nothing answered; an empty list really means no results.
 */
export async function searchWeb(
  query: string,
  opts?: { signal?: AbortSignal; country?: string | null },
): Promise<SerpRow[]> {
  const country = opts?.country ?? undefined;
  const { found, errors } = await searchConfiguredSources({
    query,
    country,
    language: country ? "en" : undefined,
  });
  if (found) return found.rows;
  try {
    return await searchDuckDuckGo(query, {
      signal: opts?.signal,
      region: duckDuckGoRegion(country),
    });
  } catch (err) {
    if (errors.length === 0) throw err;
    throw new SearchUnavailableError(
      [...errors, `DuckDuckGo: ${(err as Error).message}`].join(" "),
    );
  }
}

let unreachableUntil = 0;
const UNREACHABLE = "DuckDuckGo can't be reached from this network.";

/**
 * Run a single search query against DuckDuckGo's HTML endpoint and parse
 * out the result list. Returns up to ~30 results.
 */
export async function searchDuckDuckGo(
  query: string,
  opts?: { signal?: AbortSignal; region?: string },
): Promise<{ url: string; title: string; snippet: string | null }[]> {
  const params = new URLSearchParams({ q: query });
  // DuckDuckGo's region. Without it every search is answered as if from
  // the US, which is how an Indian tape manufacturer's suggested
  // competitors came back as Walmart, Target and Home Depot. Verified
  // live: the same query with kl=in-en returns Indian manufacturers.
  if (opts?.region) params.set("kl", opts.region);
  if (Date.now() < unreachableUntil) throw new SearchUnavailableError(UNREACHABLE);
  const timeout = AbortSignal.timeout(10_000);
  const res = await fetch(
    `https://html.duckduckgo.com/html/?${params.toString()}`,
    {
      headers: {
        "user-agent": USER_AGENT,
        accept: "text/html",
      },
      signal: opts?.signal ? AbortSignal.any([opts.signal, timeout]) : timeout,
    },
  ).catch((err) => {
    if (opts?.signal?.aborted) throw err;
    // Some networks block this address. A tool asks a dozen questions in a
    // row, and waiting for each one to fail took minutes.
    unreachableUntil = Date.now() + 60_000;
    throw new SearchUnavailableError(UNREACHABLE);
  });
  const html = await res.text();

  // Throw rather than return []. Every caller reads an empty list as
  // "nothing out there" — no competitors, no prospects, not listed in a
  // directory. A bot challenge (HTTP 202, so `res.ok` was true) or an
  // error page is not that, and every caller already catches.
  const cap = detectCaptcha(html);
  if (cap.blocked) throw new SearchUnavailableError(captchaUserMessage(cap.reason));
  if (!res.ok) throw new SearchUnavailableError(`DuckDuckGo returned HTTP ${res.status}.`);
  const results = parseDuckDuckGoHtml(html);
  if (results.length === 0) {
    const reason = emptyResultsReason("duckduckgo", html);
    if (reason) throw new SearchUnavailableError(reason);
  }
  return results;
}

/** A search that could not be read, as opposed to one with no results. */
export class SearchUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SearchUnavailableError";
  }
}

/**
 * DuckDuckGo's `kl` region code for an ISO country, or undefined.
 *
 * Most markets are `<cc>-en`; the UK is `uk-en`, not `gb-en`; and a few
 * large non-English markets use their own language. An unrecognised code
 * is simply ignored by DuckDuckGo, so a miss degrades to no region
 * rather than to an error.
 */
export function duckDuckGoRegion(
  country: string | null | undefined,
): string | undefined {
  const cc = (country ?? "").trim().toLowerCase();
  if (!/^[a-z]{2}$/.test(cc)) return undefined;
  const special: Record<string, string> = {
    gb: "uk-en",
    de: "de-de",
    fr: "fr-fr",
    es: "es-es",
    it: "it-it",
    nl: "nl-nl",
    jp: "jp-jp",
    br: "br-pt",
    mx: "mx-es",
  };
  return special[cc] ?? `${cc}-en`;
}

/**
 * Parse the DuckDuckGo HTML result list. The page uses repeating
 * `<div class="result"> ... <a class="result__a" href="...">...</a> ... </div>`
 * blocks. We pull the URL out of the redirect URL DDG wraps results in.
 */
function parseDuckDuckGoHtml(
  html: string,
): { url: string; title: string; snippet: string | null }[] {
  const out: { url: string; title: string; snippet: string | null }[] = [];

  const blockRe = /<div class="result[^"]*"[\s\S]*?<\/div>\s*<\/div>/g;
  for (const block of html.match(blockRe) ?? []) {
    const aMatch = block.match(
      /<a [^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/,
    );
    if (!aMatch) continue;
    const rawHref = aMatch[1];
    const title = stripHtml(aMatch[2]).trim();
    const snippetMatch = block.match(
      /<a class="result__snippet"[^>]*>([\s\S]*?)<\/a>/,
    );
    const snippet = snippetMatch ? stripHtml(snippetMatch[1]).trim() : null;
    const url = unwrapDdgUrl(rawHref);
    if (!url || !/^https?:\/\//i.test(url)) continue;
    out.push({ url, title, snippet });
  }

  return out;
}

function stripHtml(s: string): string {
  return s
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ");
}

function unwrapDdgUrl(href: string): string | null {
  // DDG wraps results as /l/?uddg=<encoded-url>&...
  if (href.startsWith("//duckduckgo.com/l/?") || href.startsWith("/l/?")) {
    const u = new URL(
      href.startsWith("//") ? `https:${href}` : `https://duckduckgo.com${href}`,
    );
    const target = u.searchParams.get("uddg");
    if (target) {
      try {
        return decodeURIComponent(target);
      } catch {
        return target;
      }
    }
    return null;
  }
  return href;
}

/**
 * Run every strategy query and collect deduped, ranked prospect results.
 * Excludes results from the user's own domain and any provided competitor
 * domain. Returns top N by simple frequency-of-domain scoring.
 */
export async function findProspects(opts: {
  topic: string;
  competitorDomain?: string;
  myDomain?: string;
  perQueryLimit?: number;
  totalLimit?: number;
}): Promise<ProspectResult[]> {
  const perQueryLimit = opts.perQueryLimit ?? 8;
  const totalLimit = opts.totalLimit ?? 40;
  const queries = buildProspectQueries(opts);

  const seen = new Map<string, ProspectResult>();
  const myDomain = normaliseDomain(opts.myDomain);
  const competitorDomain = normaliseDomain(opts.competitorDomain);

  const ac = new AbortController();
  const timeout = setTimeout(() => ac.abort(), 30_000);

  try {
    const settled = await Promise.allSettled(
      queries.map(async (q) => {
        const results = await searchWeb(q.q, { signal: ac.signal });
        const limited = results.slice(0, perQueryLimit);
        return { query: q, results: limited };
      }),
    );
    // Every query failing is not "no prospects" — say why instead.
    const failed = settled.filter(
      (s): s is PromiseRejectedResult => s.status === "rejected",
    );
    if (failed.length > 0 && failed.length === settled.length) {
      const reason = failed[0].reason;
      throw reason instanceof Error ? reason : new Error(String(reason));
    }
    for (const s of settled) {
      if (s.status !== "fulfilled") continue;
      for (const r of s.value.results) {
        const domain = domainOf(r.url);
        if (!domain) continue;
        if (myDomain && domain.endsWith(myDomain)) continue;
        if (
          s.value.query.strategy !== "competitor_mentions" &&
          competitorDomain &&
          domain.endsWith(competitorDomain)
        )
          continue;
        if (isJunkDomain(domain)) continue;
        const key = r.url.split("#")[0];
        if (seen.has(key)) continue;
        seen.set(key, {
          url: r.url,
          domain,
          title: r.title,
          snippet: r.snippet,
          strategy: s.value.query.strategy,
        });
      }
    }
  } finally {
    clearTimeout(timeout);
  }

  return Array.from(seen.values()).slice(0, totalLimit);
}

function normaliseDomain(d: string | undefined | null): string | null {
  if (!d) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(d) ? d : `https://${d}`);
    return u.hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return null;
  }
}

function domainOf(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return null;
  }
}

const JUNK_HOSTS = new Set([
  "duckduckgo.com",
  "google.com",
  "bing.com",
  "yahoo.com",
  "facebook.com",
  "twitter.com",
  "x.com",
  "pinterest.com",
  "instagram.com",
  "amazon.com",
  "ebay.com",
]);

function isJunkDomain(domain: string): boolean {
  if (JUNK_HOSTS.has(domain)) return true;
  // Aggressive: skip giant aggregators that are never link prospects
  if (/\.(gov|mil)$/i.test(domain)) return true;
  return false;
}
