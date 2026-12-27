/**
 * Broken-link finder. Fetches a single URL, extracts every <a href> link,
 * then makes parallel HEAD requests to every external + internal target to
 * detect 404/410/timeouts.
 */

import { attr, decodeEntities, imgTags } from "./html-text";
import { errorText } from "./network-error";
import { guardedFetch } from "./url-guard";

export type LinkCheck = {
  href: string;
  anchor: string;
  /** "internal" if same hostname as source, else "external". */
  scope: "internal" | "external";
  status: number;
  ok: boolean;
  redirected: boolean;
  finalUrl: string | null;
  error?: string;
};

export type BrokenLinksResult =
  | {
      ok: true;
      sourceUrl: string;
      totalLinks: number;
      /** The address doesn't work: 404, 410, a server error, or no such site. */
      broken: LinkCheck[];
      /** No verdict: the site refused this check or was too slow for it. */
      unchecked: LinkCheck[];
      ok_links: LinkCheck[];
    }
  | { ok: false; error: string };

const MAX_LINKS = 200; // be polite + bound work

async function fetchText(
  url: string,
  timeoutMs = 12_000,
): Promise<{ ok: boolean; status: number; body: string; finalUrl: string }> {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), timeoutMs);
  try {
    const res = await guardedFetch(url, {
      signal: c.signal,
      headers: {
        "user-agent":
          "Mozilla/5.0 (compatible; SeoToolBot/0.1; +https://localhost)",
        accept: "text/html,application/xhtml+xml",
      },
    });
    return {
      ok: res.ok,
      status: res.status,
      body: await res.text(),
      finalUrl: res.url,
    };
  } finally {
    clearTimeout(t);
  }
}

async function checkLink(
  url: string,
  timeoutMs = 8_000,
): Promise<{
  status: number;
  ok: boolean;
  redirected: boolean;
  finalUrl: string | null;
  error?: string;
}> {
  const ask = (method: "HEAD" | "GET") =>
    guardedFetch(url, {
      method,
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        "user-agent": "Mozilla/5.0 (compatible; SeoToolBot/0.1; +https://localhost)",
        accept: "text/html,*/*;q=0.8",
      },
    });
  try {
    // HEAD is quicker, but plenty of servers answer it with an error for a
    // page that opens fine, so only a GET can call a link broken.
    let res = await ask("HEAD").catch(() => null);
    if (!res?.ok) {
      await res?.body?.cancel().catch(() => undefined);
      res = await ask("GET");
      await res.body?.cancel().catch(() => undefined);
    }
    return {
      status: res.status,
      ok: res.ok,
      redirected: res.redirected,
      finalUrl: res.url ?? null,
    };
  } catch (err) {
    return {
      status: 0,
      ok: false,
      redirected: false,
      finalUrl: null,
      error: /abort|timeout/i.test(`${(err as Error).name} ${(err as Error).message}`)
        ? `No answer within ${timeoutMs / 1000} seconds.`
        : errorText(err),
    };
  }
}

/** Broken for a visitor, as opposed to closed to this check. */
export function isBroken(r: { status: number; ok: boolean; error?: string }): boolean {
  if (r.ok) return false;
  if (r.status === 0) return /ENOTFOUND|ECONNREFUSED|getaddrinfo|certificate|CERT_|does(?:n't| not) (?:exist|resolve)/i.test(r.error ?? "");
  // 503 is what several firewalls send to a visitor they take for a robot.
  return r.status === 404 || r.status === 410 || (r.status >= 500 && r.status !== 503);
}

function extractLinks(
  html: string,
  baseUrl: string,
): { href: string; anchor: string }[] {
  const links: { href: string; anchor: string }[] = [];
  const re = /<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  const page = html.replace(/<!--[\s\S]*?-->/g, "");
  while ((m = re.exec(page))) {
    // A link to a section still needs its page to exist.
    const rawHref = decodeEntities(m[1]).trim().split("#")[0];
    if (!rawHref) continue;
    if (
      rawHref.startsWith("javascript:") ||
      rawHref.startsWith("mailto:") ||
      rawHref.startsWith("tel:")
    ) {
      continue;
    }
    let absolute: URL;
    try {
      absolute = new URL(rawHref, baseUrl);
    } catch {
      continue;
    }
    if (absolute.protocol !== "http:" && absolute.protocol !== "https:")
      continue;
    const words = decodeEntities((m[2] ?? "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    const anchor = (
      words || (imgTags(m[2] ?? "").map((t) => attr(t, "alt")?.trim()).find(Boolean) ?? "")
    ).slice(0, 80);
    links.push({ href: absolute.toString(), anchor });
  }
  // De-dupe by URL
  const seen = new Set<string>();
  const out: typeof links = [];
  for (const l of links) {
    if (seen.has(l.href)) continue;
    seen.add(l.href);
    out.push(l);
    if (out.length >= MAX_LINKS) break;
  }
  return out;
}

export async function findBrokenLinks(
  rawUrl: string,
): Promise<BrokenLinksResult> {
  if (!rawUrl?.trim()) return { ok: false, error: "URL is required" };
  const sourceUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;

  let page;
  try {
    page = await fetchText(sourceUrl);
  } catch (err) {
    return {
      ok: false,
      error: `Couldn't fetch the page: ${(err as Error).message}`,
    };
  }
  if (!page.ok) {
    return { ok: false, error: `Source page returned ${page.status}` };
  }

  let baseHost = "";
  try {
    baseHost = new URL(page.finalUrl).hostname.replace(/^www\./i, "");
  } catch {
    return { ok: false, error: "Couldn't parse final URL" };
  }

  const links = extractLinks(page.body, page.finalUrl);
  if (links.length === 0) {
    return {
      ok: true,
      sourceUrl: page.finalUrl,
      totalLinks: 0,
      broken: [],
      unchecked: [],
      ok_links: [],
    };
  }

  // Concurrency-limited check (max 10 in flight)
  const results: LinkCheck[] = [];
  const queue = [...links];
  async function worker() {
    while (queue.length > 0) {
      const link = queue.shift();
      if (!link) return;
      let host = "";
      try {
        host = new URL(link.href).hostname.replace(/^www\./i, "");
      } catch {
        // skip
      }
      const scope: LinkCheck["scope"] =
        host === baseHost ? "internal" : "external";
      const r = await checkLink(link.href);
      results.push({
        ...link,
        scope,
        ...r,
      });
    }
  }
  await Promise.all(Array.from({ length: 10 }, () => worker()));

  const broken = results.filter(isBroken);
  const unchecked = results.filter((r) => !r.ok && !isBroken(r));
  const ok_links = results.filter((r) => r.ok);

  return {
    ok: true,
    sourceUrl: page.finalUrl,
    totalLinks: results.length,
    broken,
    unchecked,
    ok_links,
  };
}
