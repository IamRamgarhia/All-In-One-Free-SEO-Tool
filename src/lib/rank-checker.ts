import { type Page } from "playwright";
import { withBrowserContext } from "./browser-pool";
import { captchaUserMessage, detectCaptcha, emptyResultsReason } from "./captcha-detect";
import { normaliseCountry } from "./countries";
import { urlMatchesDomain } from "./serp/match";
import { withRankBackoff } from "./rank-backoff";
import { getSetting } from "./settings-store";

export type RankCheckResult = {
  query: string;
  domain: string;
  engine: "google" | "duckduckgo";
  position: number | null; // null if not found in top 100
  url: string | null;
  checkedAt: Date;
  device: "desktop" | "mobile";
  resultsScanned: number;
  screenshotBuffer?: Buffer;
  error?: string;
};

/**
 * Realistic mobile UA + viewport for mobile rank checks. Pixel 7 Pro user
 * agent — Google serves mobile SERP layout for known mobile fingerprints.
 */
const MOBILE_UA =
  "Mozilla/5.0 (Linux; Android 13; Pixel 7 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.6723.91 Mobile Safari/537.36";
const MOBILE_VIEWPORT = { width: 412, height: 915 };

/**
 * Desktop UA for the plain-HTTP DuckDuckGo path. Must look like a real
 * browser: DDG's /html/ endpoint serves a 403 error page to obviously
 * automated clients, and a bot-shaped UA is the easiest way to trip it.
 */
const DESKTOP_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

function normalizeDomain(input: string): string {
  return input
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .replace(/\/.*$/, "")
    .toLowerCase();
}

/**
 * Moved to serp/match.ts, which SearXNG and Brave also use. Kept as a
 * local alias so the call sites below read unchanged — the point of the
 * move is that there is now one implementation, not three.
 */
const urlMatches = urlMatchesDomain;

/**
 * Decide what a finished Google scan actually means.
 *
 * Extracted from checkOnGoogle so the one judgement that matters can be
 * tested without a browser: whether "we did not find the domain" is a
 * measurement or a guess.
 *
 * The paging loop above exists because Google stopped honouring
 * `&num=100`, which made everything ranking 11+ report as "not found"
 * — a drop in the history that never happened. A captcha part-way
 * through the paging reintroduces exactly that: blocked on page 3, we
 * have seen results 1-20 and never looked at 21-100, so a domain
 * ranking #34 comes back as `position: null`. Not finding it in a
 * truncated scan is not evidence of absence, so it carries the reason
 * and the caller falls back to DuckDuckGo instead of recording a drop.
 *
 * Finding it is unaffected: a position seen is a position, however
 * early the scan stopped.
 */
export function resolveGoogleScan(opts: {
  hrefs: string[];
  domain: string;
  /** Reason the scan stopped before the end of the index, if it did. */
  truncatedBy: string | null;
}): { position: number | null; url: string | null; error?: string } {
  for (let i = 0; i < opts.hrefs.length; i++) {
    if (urlMatches(opts.hrefs[i], opts.domain)) {
      return { position: i + 1, url: opts.hrefs[i] };
    }
  }
  if (opts.truncatedBy) {
    return {
      position: null,
      url: null,
      error: `${opts.truncatedBy} Only the first ${opts.hrefs.length} results were checked, so "not ranking" could not be confirmed.`,
    };
  }
  return { position: null, url: null };
}

/**
 * Collapse a result URL to the identity we rank on: host + path, no
 * scheme, no www, no query, no hash, no trailing slash.
 *
 * Why this exists: a single Google (or DDG) result renders SEVERAL
 * anchors — the title link, sitelinks, breadcrumb, "About this result".
 * Counting raw hrefs made position = "index of the Nth anchor", not
 * "index of the Nth result", so a genuine #3 could be reported as #9.
 * Deduping on this key restores one entry per result.
 */
export function resultKey(href: string): string | null {
  try {
    const u = new URL(href);
    const host = u.hostname.replace(/^www\./i, "").toLowerCase();
    const path = u.pathname.replace(/\/+$/, "");
    return `${host}${path}`;
  } catch {
    return null;
  }
}

/**
 * Reduce a raw href list to one entry per distinct result, preserving
 * SERP order. First occurrence wins — Google emits the main title link
 * before its sitelinks, so the first hit is the one whose position we
 * want.
 */
export function dedupeResults(hrefs: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const h of hrefs) {
    const key = resultKey(h);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(h);
  }
  return out;
}

/**
 * DuckDuckGo's HTML endpoint wraps every result in its own redirector:
 *
 *   //duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fpage&rut=...
 *
 * Read back through the DOM these resolve to `https://duckduckgo.com/l/?...`,
 * which the old code discarded as a DuckDuckGo-internal link — so the
 * filtered list was ALWAYS empty and every DDG check reported "not
 * ranking" regardless of the real position. Since DDG is the fallback
 * used whenever Google blocks the headless browser, that was the common
 * path.
 *
 * Returns the real destination, or null when the link is a DDG ad
 * (`y.js?ad_domain=`) or can't be unwrapped.
 */
export function unwrapDuckDuckGoUrl(href: string): string | null {
  let target = href;
  try {
    // Protocol-relative hrefs (//duckduckgo.com/l/?...) need a base.
    const u = new URL(href, "https://duckduckgo.com");
    if (/(^|\.)duckduckgo\.com$/i.test(u.hostname)) {
      const uddg = u.searchParams.get("uddg");
      if (!uddg) return null;
      target = uddg;
    }
  } catch {
    return null;
  }

  try {
    const t = new URL(target);
    // DDG ad slots point at duckduckgo.com/y.js?ad_domain=... — never a
    // real organic result, and counting one would shift every genuine
    // position down by one.
    if (/(^|\.)duckduckgo\.com$/i.test(t.hostname)) return null;
    if (!/^https?:$/.test(t.protocol)) return null;
    return t.toString();
  } catch {
    return null;
  }
}

/** Google serves ~10 organic results per page since &num=100 was retired. */
const GOOGLE_RESULTS_PER_PAGE = 10;
/** 10 pages × 10 results = the "top 100" the UI promises. */
const GOOGLE_PAGES_TO_SCAN = 10;

/**
 * Non-organic hosts that show up inside #search and must never occupy a
 * rank: Google's own properties, ad click-throughs, and static assets.
 *
 * The TLD is matched as 1-2 short labels (`google.com`, `google.co.uk`)
 * followed by end-of-host, NOT as `google\.[a-z.]+` — that earlier form
 * matched greedily across dots, so a legitimate result on a host like
 * `blog.google.dev.example.com` was silently dropped from the ranking
 * and every result below it shifted up a position.
 *
 * YouTube is deliberately absent: a youtube.com result in the organic
 * block IS an organic result and has to keep its rank.
 */
export const GOOGLE_NON_ORGANIC =
  /^https?:\/\/(?:[a-z0-9-]+\.)*(?:google(?:\.[a-z]{2,3}){1,2}|googleadservices\.com|googleusercontent\.com|gstatic\.com)(?::\d+)?(?:[/?#]|$)/i;

/**
 * Pull the organic result links from a Google SERP, in order.
 *
 * The old selector (`a[jsname][href^='http']`) matched every anchor
 * Google renders — People Also Ask entries, Top Stories, video
 * carousels, sitelinks, "About this result" — so `index + 1` was the
 * index of the Nth *anchor*, not the Nth *result*, and reported
 * positions were systematically worse than reality.
 *
 * Organic results are the ones whose anchor wraps an <h3> title. That
 * holds across Google's layout churn far better than jsname/class
 * hashes do, and it naturally excludes PAA (no h3 link), ad units
 * (rendered outside #search / marked with data-text-ad), and the
 * "About this result" affordances.
 */
async function extractGoogleOrganicHrefs(page: Page): Promise<string[]> {
  const hrefs = await page.$$eval(
    "#search a[href^='http']:has(h3), #rso a[href^='http']:has(h3)",
    (els: Element[]) =>
      els
        .filter((a) => !a.closest("[data-text-ad], .uEierd, #tads, #bottomads"))
        .map((a) => (a as HTMLAnchorElement).href)
        .filter(Boolean),
  );

  // Layout fallback: if :has() found nothing (very old markup or a
  // stripped-down SERP), fall back to anything inside the results
  // container. Deduping downstream keeps this from over-counting.
  const raw =
    hrefs.length > 0
      ? hrefs
      : await page.$$eval("div#search a[href^='http']", (els: Element[]) =>
          els.map((a) => (a as HTMLAnchorElement).href).filter(Boolean),
        );

  return raw.filter((h: string) => !GOOGLE_NON_ORGANIC.test(h));
}

async function captureScreenshot(page: Page): Promise<Buffer | undefined> {
  try {
    // Clip to the ACTUAL viewport, not a hardcoded 1280×900. On mobile
    // checks the viewport is 412×915, so the old fixed clip asked for a
    // region wider than the page — Playwright threw and every mobile
    // rank check silently came back without its screenshot.
    const vp = page.viewportSize();
    const buffer = await page.screenshot({
      type: "jpeg",
      quality: 70,
      fullPage: false,
      clip: {
        x: 0,
        y: 0,
        width: vp?.width ?? 1280,
        height: Math.min(vp?.height ?? 900, 900),
      },
    });
    return buffer as Buffer;
  } catch {
    return undefined;
  }
}

/**
 * The one reader of Google positions. Local rank and "Where do I rank"
 * each had their own; both read a single page and reported it as a top 50
 * or a top 100.
 */
export async function checkOnGoogle(
  query: string,
  domain: string,
  withScreenshot = false,
  locale?: { country?: string; language?: string; city?: string },
  device: "desktop" | "mobile" = "desktop",
  scan: {
    /** Pages of ten to read. Defaults to all of them. */
    maxPages?: number;
    /** Read something else off page one, such as the map pack. */
    onFirstPage?: (page: Page) => Promise<void>;
  } = {},
): Promise<RankCheckResult> {
  const maxPages = Math.min(scan.maxPages ?? GOOGLE_PAGES_TO_SCAN, GOOGLE_PAGES_TO_SCAN);
  return withBrowserContext(
    async (context) => {
      const page = await context.newPage();
      const checkedAt = new Date();
      let resultsScanned = 0;

      try {
    const country = (locale?.country ?? "US").toUpperCase();
    const lang = locale?.language ?? "en";
    // For city-level checks, prepend the city to the query — that's what
    // produces a localised SERP without needing IP-spoofing infrastructure.
    const finalQuery = locale?.city ? `${query} ${locale.city}` : query;

    const collected: string[] = [];
    let screenshotBuffer: Buffer | undefined;
    // Why we stopped paging early, when stopping early leaves the answer
    // incomplete. Reaching the end of the index or finding the domain are
    // both complete answers; a captcha on page 3 is not, because results
    // 21+ were never looked at. See resolveGoogleScan.
    let truncatedBy: string | null = null;

    // Google stopped honouring &num=100 in late 2025 — it now returns one
    // page of ~10 results no matter what you ask for. Requesting 100 and
    // calling the result "top 100" meant anything ranking 11+ came back
    // as "not found", indistinguishable from a genuine drop-off. Page
    // through with &start= instead, stopping as soon as a page yields no
    // new results (end of index) or we find the domain.
    for (let pageIndex = 0; pageIndex < maxPages; pageIndex++) {
      const start = pageIndex * GOOGLE_RESULTS_PER_PAGE;
      const url =
        `https://www.google.com/search?q=${encodeURIComponent(finalQuery)}` +
        `&hl=${encodeURIComponent(lang)}&gl=${normaliseCountry(country)}&pws=0` +
        (start > 0 ? `&start=${start}` : "");
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 });
      // small delay so client-side hydration has a chance to render
      await page.waitForTimeout(500);

      // Detect captcha / consent / unusual-traffic
      const html = await page.content();
      const cap = detectCaptcha(html);
      if (cap.blocked) {
        // Blocked mid-scan: if earlier pages produced results, report what
        // we have rather than throwing the whole check away.
        if (collected.length === 0) {
          return {
            query,
            domain,
            engine: "google",
            position: null,
            url: null,
            checkedAt,
            device,
            resultsScanned: 0,
            error: captchaUserMessage(cap.reason),
          };
        }
        truncatedBy = captchaUserMessage(cap.reason);
        break;
      }

      const pageHrefs = await extractGoogleOrganicHrefs(page);

      if (pageIndex === 0) await scan.onFirstPage?.(page);

      // Screenshot the first page only — that's the one users recognise.
      if (withScreenshot && pageIndex === 0) {
        screenshotBuffer = await captureScreenshot(page);
      }

      const before = collected.length;
      collected.push(...pageHrefs);
      // Dedupe as we go so "did this page add anything?" is measured on
      // real results, not repeated sitelinks from the previous page.
      const merged = dedupeResults(collected);
      collected.length = 0;
      collected.push(...merged);

      // No new results → we've reached the end of what Google will serve.
      if (collected.length === before) break;

      // Found it — no need to keep paging.
      if (collected.some((h) => urlMatches(h, domain))) break;
    }

    const filtered = collected;
    resultsScanned = filtered.length;

    // Zero results is only "not ranking" when Google said it had none.
    // Otherwise the page was an interstitial or a layout the selectors no
    // longer match, and "not ranking" would put a drop in the history
    // that never happened.
    if (filtered.length === 0) {
      const reason = emptyResultsReason("google", await page.content());
      if (reason) {
        return {
          query,
          domain,
          engine: "google",
          position: null,
          url: null,
          checkedAt,
          device,
          resultsScanned: 0,
          screenshotBuffer,
          error: reason,
        };
      }
    }

    const outcome = resolveGoogleScan({
      hrefs: filtered,
      domain,
      truncatedBy,
    });

    return {
      query,
      domain,
      engine: "google",
      position: outcome.position,
      url: outcome.url,
      checkedAt,
      device,
      resultsScanned,
      screenshotBuffer,
      ...(outcome.error ? { error: outcome.error } : {}),
    };
  } catch (err) {
    return {
          query,
          domain,
          engine: "google",
          position: null,
          url: null,
          checkedAt,
          device,
          resultsScanned,
          error: (err as Error).message,
        };
      } finally {
        await page.close().catch(() => {});
      }
    },
    // If we're capturing a screenshot we need images to load; otherwise
    // block heavy resources to keep memory low on rank checks.
    device === "mobile"
      ? {
          viewport: MOBILE_VIEWPORT,
          userAgent: MOBILE_UA,
          blockHeavyResources: !withScreenshot,
        }
      : {
          viewport: { width: 1280, height: 900 },
          blockHeavyResources: !withScreenshot,
        },
  );
}

/**
 * Decode the HTML entities that appear inside href attributes in raw
 * markup. `&amp;` in particular — without decoding it, `&amp;rut=...`
 * ends up inside the `uddg` query value and the unwrapped URL is wrong.
 * The DOM did this for us; parsing raw HTML does not.
 */
function decodeAttr(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)));
}

/**
 * Extract result hrefs from a raw DuckDuckGo HTML SERP.
 *
 * `a.result__a` is the title link; `a.result__url` is the display URL
 * for the SAME result, so matching both double-counts every entry.
 */
export function extractDuckDuckGoHrefs(html: string): string[] {
  const out: string[] = [];
  const re = /<a\b[^>]*class="[^"]*\bresult__a\b[^"]*"[^>]*href="([^"]+)"/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) out.push(decodeAttr(m[1]));

  // Some responses put href before class on the same anchor.
  if (out.length === 0) {
    const re2 = /<a\b[^>]*href="([^"]+)"[^>]*class="[^"]*\bresult__a\b[^"]*"/gi;
    while ((m = re2.exec(html))) out.push(decodeAttr(m[1]));
  }
  return out;
}

/**
 * DuckDuckGo rank check over plain HTTP — deliberately NOT the browser
 * pool.
 *
 * `duckduckgo.com/html/` is DDG's no-JavaScript endpoint. Driving a
 * headless browser at it returns **HTTP 403**: verified live, the
 * Playwright request gets a 273-byte error page while a plain fetch with
 * the same user-agent gets 200 and ten results. So the previous
 * implementation could never have worked regardless of selectors — the
 * page it parsed was an error page.
 *
 * Using fetch is also strictly better here: no browser launch (seconds
 * saved per keyword), no context from the concurrency-capped pool held
 * while a fallback runs, and no headless fingerprint to detect.
 */
async function checkOnDuckDuckGo(
  query: string,
  domain: string,
  device: "desktop" | "mobile" = "desktop",
): Promise<RankCheckResult> {
  const checkedAt = new Date();
  const base = {
    query,
    domain,
    engine: "duckduckgo" as const,
    checkedAt,
    device,
  };

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20_000);
  try {
    const res = await fetch(
      `https://duckduckgo.com/html/?q=${encodeURIComponent(query)}`,
      {
        signal: ctl.signal,
        headers: {
          "user-agent": device === "mobile" ? MOBILE_UA : DESKTOP_UA,
          accept: "text/html,application/xhtml+xml",
          "accept-language": "en-US,en;q=0.9",
        },
      },
    );

    const html = await res.text();
    return { ...base, ...readDuckDuckGoResponse(res.status, html, domain) };
  } catch (err) {
    return {
      ...base,
      position: null,
      url: null,
      resultsScanned: 0,
      error: (err as Error).message,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Turn a DuckDuckGo HTML response into a rank reading.
 *
 * Separate from the fetch so it can be run against captured pages. The
 * bug it exists for: DuckDuckGo's bot challenge arrives as HTTP 202,
 * which passed the old `res.ok` check, parsed to zero results, and was
 * returned as "not ranking" with no error — on the fallback that runs
 * whenever Google blocks the browser.
 */
export function readDuckDuckGoResponse(
  status: number,
  html: string,
  domain: string,
): Pick<RankCheckResult, "position" | "url" | "resultsScanned" | "error"> {
  const failed = (error: string) => ({
    position: null,
    url: null,
    resultsScanned: 0,
    error,
  });

  const cap = detectCaptcha(html);
  if (cap.blocked) return failed(captchaUserMessage(cap.reason));
  if (status < 200 || status >= 300) {
    return failed(`DuckDuckGo returned HTTP ${status}.`);
  }

  // Unwrap DDG's /l/?uddg= redirector and drop ad slots. Without this
  // every href looks like a duckduckgo.com link and the old filter
  // discarded all of them — which is why DDG checks always returned
  // "not ranking".
  const filtered = dedupeResults(
    extractDuckDuckGoHrefs(html)
      .map(unwrapDuckDuckGoUrl)
      .filter((h): h is string => h !== null),
  );

  if (filtered.length === 0) {
    const reason = emptyResultsReason("duckduckgo", html);
    if (reason) return failed(reason);
  }

  const i = filtered.findIndex((h) => urlMatches(h, domain));
  return i >= 0
    ? { position: i + 1, url: filtered[i], resultsScanned: filtered.length }
    : { position: null, url: null, resultsScanned: filtered.length };
}

/**
 * Look up the rank of `domain` for `query`. Tries Google first, falls back
 * to DuckDuckGo if Google blocks (which it often does for headless browsers).
 */
export async function checkRank(
  query: string,
  rawDomain: string,
  options: {
    screenshot?: boolean;
    country?: string;
    language?: string;
    city?: string;
    device?: "desktop" | "mobile";
  } = {},
): Promise<RankCheckResult> {
  const domain = normalizeDomain(rawDomain);
  const device = options.device ?? "desktop";

  const unavailable = (error: string): RankCheckResult => ({
    query,
    domain: rawDomain,
    engine: "google",
    position: null,
    url: null,
    checkedAt: new Date(),
    device,
    resultsScanned: 0,
    error,
  });
  if (await getSetting<boolean>("browser.disable_rank_check")) {
    return unavailable("Rank checking is disabled in Settings → Browser pool (lean mode).");
  }
  if (!domain) return unavailable("Empty domain");

  const result = await withRankBackoff(async () => {
    const locale = {
      country: options.country,
      language: options.language,
      city: options.city,
    };
    const google = await checkOnGoogle(
      query,
      domain,
      options.screenshot ?? false,
      locale,
      device,
    );
    if (google.error || google.resultsScanned === 0) {
      const ddg = await checkOnDuckDuckGo(query, domain, device);
      // Prefer DDG result if Google was blocked, else return Google's null result
      if (!ddg.error) return ddg;
      // Both failed: name both. The fallback's reason alone hides that
      // Google was the first thing to go wrong.
      if (google.error) {
        return {
          ...ddg,
          error: `Google: ${google.error} DuckDuckGo fallback: ${ddg.error}`,
        };
      }
    }
    return google;
  });
  return typeof result === "number"
    ? unavailable(`Google and DuckDuckGo refused the last few checks, so automatic browser checks are paused until ${new Date(result).toISOString()}. Check again by hand to try sooner.`)
    : result;
}

/** Close the cached browser. Call this when the process is shutting down. */
export async function shutdownBrowser(): Promise<void> {
  const { closeBrowser } = await import("./browser-pool");
  await closeBrowser();
}
