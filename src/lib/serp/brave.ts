/**
 * Brave Search API as a rank source.
 *
 * An official, documented API with a free tier, which makes it the only
 * option here that is not either a browser fighting bot detection or an
 * instance you have to host. It does need a key, so it sits behind the
 * same BYO-key rule as every other paid-or-keyed integration: optional,
 * never required, and the tool works without it.
 *
 * It queries Brave's own independent index — not Google's. That is a
 * genuine difference in what is being measured, not a detail: a page
 * can sit at #3 on Brave and #30 on Google. So a Brave reading is
 * recorded as a Brave reading, and `comparePositions` refuses to
 * subtract it from a Search Console average or a Google scrape. The
 * number is useful as its own series, not as a stand-in for Google.
 */

import { normaliseCountry } from "../countries";
import { positionOf } from "./match";
import { plainText } from "./text";
import type { SerpLookup, SerpProvider, SerpRow, SerpSearch } from "./types";

const ENDPOINT = "https://api.search.brave.com/res/v1/web/search";
const TIMEOUT_MS = 20_000;
/** The API's own cap per request. */
const MAX_COUNT = 20;

/** The free tier's limit is one request a second. */
const GAP_MS = 1_100;

type BraveWebResult = { url?: unknown; title?: unknown; description?: unknown };

let nextSlot = 0;

/** Wait for this process's next free slot, so a batch is not refused. */
async function takeSlot(): Promise<void> {
  const now = Date.now();
  const at = Math.max(now, nextSlot);
  nextSlot = at + GAP_MS;
  if (at > now) await new Promise((r) => setTimeout(r, at - now));
}

/**
 * Ordered results from a Brave response.
 *
 * Exported because it parses a third party's shape, and the standing
 * rule is that anything which does needs a fixture test — these
 * responses change without notice and the failure is silent.
 */
export function parseBraveRows(body: unknown): SerpRow[] {
  const web =
    body && typeof body === "object"
      ? (body as { web?: { results?: unknown } }).web
      : undefined;
  const rows = Array.isArray(web?.results)
    ? (web.results as BraveWebResult[])
    : [];

  const out: SerpRow[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    if (typeof r?.url !== "string" || !r.url) continue;
    let key: string;
    try {
      const u = new URL(r.url);
      key = `${u.hostname.replace(/^www\./i, "").toLowerCase()}${u.pathname.replace(/\/+$/, "")}`;
    } catch {
      continue;
    }
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      url: r.url,
      title: plainText(r.title) ?? "",
      snippet: plainText(r.description),
    });
  }
  return out;
}

export function parseBraveResults(body: unknown): string[] {
  return parseBraveRows(body).map((r) => r.url);
}

/** Brave refuses any other value. From its API reference, January 2027. */
const COUNTRIES = new Set(
  "AR AU AT BE BR CA CL DK FI FR DE GR HK IN ID IT JP KR MY MX NL NZ NO CN PL PT PH RU SA ZA ES SE CH TW TR GB US".split(" "),
);
const LANGUAGES = new Set(
  "ar eu bn bg ca zh-hans zh-hant hr cs da nl en en-gb et fi fr gl de el gu he hi hu is it ja kn ko lv lt ms ml mr nb pl pt-br pt-pt pa ro ru sr sk sl es sv ta te th tr uk vi".split(" "),
);

/** The market in Brave's own codes: worldwide for a country it has no list for. */
export function braveMarket(country?: string, language?: string) {
  const cc = country && normaliseCountry(country);
  const lang = language?.toLowerCase() ?? "";
  const base = lang.split("-")[0];
  const own: Record<string, string> = {
    no: "nb",
    pt: cc === "BR" ? "pt-br" : "pt-pt",
    zh: /hant|tw|hk|mo/.test(lang) || /TW|HK|MO/.test(cc ?? "") ? "zh-hant" : "zh-hans",
  };
  return {
    country: cc && (COUNTRIES.has(cc) ? cc : "ALL"),
    search_lang: [lang, own[base], base].find((l) => l && LANGUAGES.has(l)),
  };
}

export function createBraveProvider(opts: {
  apiKey: string;
  fetchImpl?: typeof fetch;
}): SerpProvider {
  const doFetch = opts.fetchImpl ?? fetch;

  const search: SerpProvider["search"] = async ({
    query,
    country,
    language,
  }): Promise<SerpSearch> => {
    if (!opts.apiKey.trim()) {
      return { ok: false, error: "No Brave Search API key is set." };
    }

    const params = new URLSearchParams({ q: query, count: String(MAX_COUNT) });
    for (const [name, value] of Object.entries(braveMarket(country, language))) {
      if (value) params.set(name, value);
    }

    if (!opts.fetchImpl) await takeSlot();
    let res: Response;
    try {
      res = await doFetch(`${ENDPOINT}?${params}`, {
        headers: {
          accept: "application/json",
          "accept-encoding": "gzip",
          "x-subscription-token": opts.apiKey.trim(),
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      return {
        ok: false,
        error: `Couldn't reach the Brave Search API: ${(err as Error).message}`,
      };
    }

    // Each of these needs its own message. "It didn't work" sends
    // somebody to check the wrong thing — the exact failure mode the
    // AI layer was fixed for.
    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        error:
          "Brave Search rejected the API key. Check it in Settings, or generate a new one at api.search.brave.com.",
      };
    }
    if (res.status === 429) {
      return {
        ok: false,
        error:
          "Brave Search rate-limited us. The free tier allows one request per second and a monthly cap — rank checks will resume on their own.",
      };
    }
    if (!res.ok) {
      return { ok: false, error: `Brave Search returned HTTP ${res.status}.` };
    }

    let body: unknown;
    try {
      body = JSON.parse(await res.text());
    } catch {
      return {
        ok: false,
        error: "Brave Search returned a response we couldn't read.",
      };
    }

    const rows = parseBraveRows(body);
    if (rows.length === 0) {
      // An empty web section is not "position 21+". It is no answer.
      return {
        ok: false,
        error: "Brave Search returned no web results for this query.",
      };
    }

    return {
      ok: true,
      rows,
      // Says what was actually searched. Not finding a domain in
      // Brave's top 20 is a much weaker claim than not finding it in
      // Google's top 100, and the number must not pretend otherwise.
      detail: `Brave's own index, top ${rows.length}`,
    };
  };

  return {
    id: "brave",
    label: "Brave Search",
    search,
    async lookup({ domain, ...q }): Promise<SerpLookup> {
      const r = await search(q);
      if (!r.ok) return r;
      const hit = positionOf(
        r.rows.map((x) => x.url),
        domain,
      );
      return {
        ok: true,
        position: hit?.position ?? null,
        url: hit?.url ?? null,
        resultsScanned: r.rows.length,
        detail: r.detail,
      };
    },
  };
}
