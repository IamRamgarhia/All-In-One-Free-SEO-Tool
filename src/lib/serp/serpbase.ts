/**
 * SerpBase as a rank source.
 *
 * A keyed HTTP API that answers with Google's own results, which makes it
 * the one source here that is both a Google read and not a browser. Brave
 * has an official API but its own index; SearXNG merges whatever its
 * instance queries; the browser fights bot detection. This is Google's
 * organic list, asked for directly, for one country and one language.
 *
 * Like Brave it is BYO-key: optional, never required, and the tool works
 * with no key at all.
 *
 * Two things about the contract are load-bearing and both are easy to get
 * wrong:
 *
 * 1. The HTTP status is not the answer. Every response is a JSON envelope
 *    and the business outcome is its `status` field — a rejected key
 *    arrives as HTTP 200 with `status: 1001` and no results at all.
 *    Reading `organic` before checking `status` turns "our key is broken"
 *    into "this domain is not ranking", which is the exact conflation
 *    this codebase keeps finding (see types.ts).
 * 2. `organic` is only present on success. A missing list is a failure to
 *    measure, not a short answer.
 *
 * A live call also showed the result address is not where the docs say:
 * every organic row's `link`, `url` and `source_url` came back as a
 * `google.com/goto?url=…` redirect with an opaque payload, and only
 * `display_url` / `display_link` carried the site
 * (`www.reddit.com`, `https://github.com › towfiqi › serpbear`). Rows are
 * therefore read from `link`/`url` when those are real addresses and
 * otherwise from the display host. And `organic` can start at position 2
 * when the first slot is an ad or a map pack, so the row's own `position`
 * is used instead of the array index.
 *
 * The failure codes are the product's, not HTTP's: 1000 bad parameters,
 * 1001 bad key, 1003 refused (paused product / expired key), 1020 out of
 * credits, 1029 rate-limited, and 1500/1502/1503/1504 upstream trouble.
 * None of them are billed, and the response carries no results, so each
 * one has to become `ok: false` with a message that names the fix. The
 * `request_id` goes into every message: it is the only handle support
 * has.
 */

import { positionOfRanked } from "./match";
import type { RankedResult } from "./match";
import type { SerpLookup, SerpProvider } from "./types";

const ENDPOINT = "https://api.serpbase.dev/google/search";
/**
 * The docs are explicit that this must stay at or above 30s: every
 * request ends on their side within 30 seconds and a client that gives up
 * first gets neither a result nor an error to act on. Five seconds of
 * margin, because a timeout we cut short is a rank check that silently
 * didn't happen.
 */
const TIMEOUT_MS = 35_000;

type OrganicItem = {
  link?: unknown;
  url?: unknown;
  display_url?: unknown;
  display_link?: unknown;
  position?: unknown;
};

/** Google's redirect wrapper, which carries no usable destination by itself. */
function isGoogleRedirect(href: string): boolean {
  try {
    const u = new URL(href);
    const host = u.hostname.replace(/^www\./i, "").toLowerCase();
    return host === "google.com" && /^\/(goto|url)\/?$/.test(u.pathname);
  } catch {
    return false;
  }
}

/** A direct http(s) address from `link` or `url`, or "". */
function directAddress(row: OrganicItem): string {
  for (const raw of [row.link, row.url]) {
    if (typeof raw !== "string" || !raw.trim()) continue;
    const href = raw.trim();
    try {
      const u = new URL(href);
      if (u.protocol !== "http:" && u.protocol !== "https:") continue;
      if (!u.hostname.includes(".")) continue;
      if (isGoogleRedirect(href)) continue;
      return href;
    } catch {
      // Not a URL — try the next field.
    }
  }
  return "";
}

/**
 * The site's host from `display_url` / `display_link`, or "".
 *
 * Live replies put the real destination only here, in one of three
 * shapes: `www.reddit.com`, `https://openseo.so`, and a breadcrumb like
 * `https://github.com › towfiqi › serpbear`. Everything from the first
 * separator on is Google's display path, not a URL, so it is dropped and
 * the origin kept.
 */
function displayHost(row: OrganicItem): string {
  for (const raw of [row.display_url, row.display_link]) {
    if (typeof raw !== "string") continue;
    const head = raw.trim().split(/[\s\u203a]+/)[0] ?? "";
    if (!head) continue;
    const href = /^https?:\/\//i.test(head) ? head : `https://${head}`;
    try {
      const u = new URL(href);
      if (u.protocol !== "http:" && u.protocol !== "https:") continue;
      if (!u.hostname.includes(".")) continue;
      return `${u.protocol}//${u.host}`;
    } catch {
      // Try the next field.
    }
  }
  return "";
}

/** One organic row's result address: a direct URL, else the display host. */
function resultAddress(row: OrganicItem): string {
  return directAddress(row) || displayHost(row);
}

/**
 * Ordered results from a SerpBase response, each with the rank the reply
 * reported for it.
 *
 * Exported because it parses a third party's shape, and the standing rule
 * is that anything which does needs a fixture test — the shape can change
 * without notice and the failure would otherwise be silent. The fixtures
 * in serpbase.test.ts come from two live calls (2026-12-15).
 *
 * A live reply had every `link`/`url`/`source_url` as a
 * `google.com/goto?url=…` wrapper with an opaque payload and only
 * `display_url` holding the site, so a parser that insisted on `link`
 * dropped every row and reported "no results" for a working query. The
 * wrapper is never decoded (its payload is not decodable); the display
 * host is the fallback. `position` comes from the row: a reply can start
 * at 2 when the first slot is an ad or a map pack, and using the array
 * index would record a real #2 as #1.
 */
export function parseSerpBaseRanked(body: unknown): RankedResult[] {
  const organic =
    body && typeof body === "object"
      ? (body as { organic?: unknown }).organic
      : undefined;
  if (!Array.isArray(organic)) return [];

  const results: RankedResult[] = [];
  const seen = new Set<string>();
  for (const [index, row] of (organic as OrganicItem[]).entries()) {
    if (!row || typeof row !== "object") continue;
    const url = resultAddress(row);
    if (!url) continue;
    let key: string;
    try {
      const u = new URL(url);
      key = `${u.hostname.replace(/^www\./i, "").toLowerCase()}${u.pathname.replace(/\/+$/, "")}`;
    } catch {
      continue;
    }
    if (seen.has(key)) continue;
    seen.add(key);
    const position =
      typeof row.position === "number" &&
      Number.isInteger(row.position) &&
      row.position >= 1
        ? row.position
        : index + 1;
    results.push({ url, position });
  }
  return results;
}

/** Just the result addresses, in order. */
export function parseSerpBaseResults(body: unknown): string[] {
  return parseSerpBaseRanked(body).map((result) => result.url);
}

/** The envelope's business status, when the body has one. */
function envelope(body: unknown): {
  status: number | null;
  error: string;
  requestId: string;
} {
  if (!body || typeof body !== "object") {
    return { status: null, error: "", requestId: "" };
  }
  const b = body as { status?: unknown; error?: unknown; request_id?: unknown };
  return {
    status: typeof b.status === "number" ? b.status : null,
    error: typeof b.error === "string" ? b.error : "",
    requestId: typeof b.request_id === "string" ? b.request_id : "",
  };
}

/**
 * What a non-zero status means for the person reading the position column.
 *
 * One message per cause, because "it didn't work" sends somebody to check
 * the wrong thing — the failure mode Brave's provider was fixed for.
 */
export function describeSerpBaseStatus(status: number, error: string): string {
  const detail = error ? ` (${error})` : "";
  switch (status) {
    case 1000:
      return `SerpBase rejected the request parameters${detail}.`;
    case 1001:
      return "SerpBase rejected the API key. Check it in Settings, or generate a new one at serpbase.dev/api-keys.";
    case 1003:
      return `SerpBase refused the request${detail}. The key may have expired, or the account may be unavailable.`;
    case 1020:
      return "SerpBase says the account is out of credits, so rank checks will fail until a pack is added at serpbase.dev/pricing.";
    case 1029:
      return "SerpBase rate-limited us — the account's QPS or concurrency limit was hit. Rank checks resume on their own.";
    case 1500:
    case 1502:
    case 1503:
    case 1504:
      return `SerpBase's upstream failed${detail}. That is on their side and worth retrying.`;
    default:
      return `SerpBase returned status ${status}${detail}.`;
  }
}

export function createSerpBaseProvider(opts: {
  apiKey: string;
  fetchImpl?: typeof fetch;
}): SerpProvider {
  const doFetch = opts.fetchImpl ?? fetch;

  return {
    id: "serpbase",
    label: "SerpBase",
    async lookup({ query, domain, country, language }): Promise<SerpLookup> {
      if (!opts.apiKey.trim()) {
        return { ok: false, error: "No SerpBase API key is set." };
      }

      const payload: Record<string, string> = { q: query };
      if (country) payload.gl = country.toUpperCase();
      if (language) payload.hl = language;

      let res: Response;
      try {
        res = await doFetch(ENDPOINT, {
          method: "POST",
          headers: {
            accept: "application/json",
            "content-type": "application/json",
            "x-api-key": opts.apiKey.trim(),
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch (err) {
        return {
          ok: false,
          error: `Couldn't reach the SerpBase API: ${(err as Error).message}`,
        };
      }

      let body: unknown;
      try {
        body = JSON.parse(await res.text());
      } catch {
        // A 5xx with an HTML body lands here too, so name the HTTP status.
        return {
          ok: false,
          error: `SerpBase returned a response we couldn't read (HTTP ${res.status}).`,
        };
      }

      const env = envelope(body);
      if (env.status !== 0) {
        const message =
          env.status === null
            ? `SerpBase returned HTTP ${res.status} without a status field.`
            : describeSerpBaseStatus(env.status, env.error);
        return {
          ok: false,
          error: env.requestId ? `${message} request_id ${env.requestId}` : message,
        };
      }

      const ranked = parseSerpBaseRanked(body);
      if (ranked.length === 0) {
        // status 0 with no organic list is not "position 21+": there is
        // nothing to rank against, so it is no answer.
        return {
          ok: false,
          error: `SerpBase returned no organic results for this query${env.requestId ? ` (request_id ${env.requestId})` : ""}.`,
        };
      }

      const hit = positionOfRanked(ranked, domain);
      const last = ranked[ranked.length - 1]?.position ?? ranked.length;
      return {
        ok: true,
        position: hit?.position ?? null,
        url: hit?.url ?? null,
        resultsScanned: ranked.length,
        // Google's own organic list, so this is comparable with Search
        // Console and the browser scrape — unlike Brave. Which market it
        // describes has to travel with the number: one country, one
        // language, one moment, and the mobile layout (the API's default;
        // SerpQuery carries no device).
        detail: `Google via SerpBase, ${ranked.length} results (positions ${ranked[0]?.position ?? 1}–${last})${country ? `, gl=${country.toUpperCase()}` : ""}${language ? `, hl=${language}` : ""}`,
      };
    },
  };
}
