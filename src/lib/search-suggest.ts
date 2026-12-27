import { languageForCountry, normaliseCountry } from "./countries";

/**
 * Search suggestions, for everything in the app that wants them.
 *
 * Five places called Google's suggestion address directly and all five
 * read a refusal as "no suggestions". Setting up one client sent about
 * 700 requests, so on 27 Dec 2026 Google stopped answering after some
 * twenty clients, and every keyword screen went on saying "0 found" as if
 * that were a fact about the topic.
 *
 * So: answers are remembered for a day, a refusal stops us asking Google
 * for half an hour, Bing's equivalent fills in, and the caller is told
 * which one answered, or that neither did.
 */

export type SuggestSource = "google" | "bing";

export type SuggestAnswer = {
  suggestions: string[];
  /** Who answered. Null means nobody did, which is not the same as "none". */
  from: SuggestSource | null;
};

const DAY = 24 * 60 * 60 * 1000;
const COOL_OFF = 30 * 60 * 1000;
const MAX_REMEMBERED = 5_000;
const USER_AGENT = "Mozilla/5.0 (compatible; SeoToolBot/0.1; +https://localhost)";

const remembered = new Map<string, { at: number; answer: SuggestAnswer }>();
const restingUntil: Record<SuggestSource, number> = { google: 0, bing: 0 };

/** For tests. */
export function resetSuggestions(): void {
  remembered.clear();
  restingUntil.google = 0;
  restingUntil.bing = 0;
}

function addressFor(source: SuggestSource, query: string, country: string): string {
  const cc = normaliseCountry(country);
  const lang = languageForCountry(country);
  const q = encodeURIComponent(query);
  return source === "google"
    ? `https://suggestqueries.google.com/complete/search?client=firefox&hl=${encodeURIComponent(lang)}&gl=${encodeURIComponent(cc.toLowerCase())}&q=${q}`
    : `https://www.bing.com/osjson.aspx?query=${q}&mkt=${encodeURIComponent(`${lang}-${cc}`)}`;
}

/** The suggestions, or null when this source would not answer. */
async function ask(
  source: SuggestSource,
  query: string,
  country: string,
): Promise<string[] | null> {
  if (Date.now() < restingUntil[source]) return null;
  try {
    const res = await fetch(addressFor(source, query, country), {
      headers: { "user-agent": USER_AGENT, accept: "application/json" },
      signal: AbortSignal.timeout(6_000),
    });
    if (res.status === 403 || res.status === 429) {
      restingUntil[source] = Date.now() + COOL_OFF;
      return null;
    }
    if (!res.ok) return null;
    const data = (await res.json()) as [string, string[]];
    if (!Array.isArray(data?.[1])) return null;
    return data[1].filter((s) => typeof s === "string" && s.trim() !== "");
  } catch {
    return null;
  }
}

export async function suggest(
  query: string,
  country: string,
  options: { only?: SuggestSource } = {},
): Promise<SuggestAnswer> {
  const key = `${options.only ?? "any"}|${normaliseCountry(country)}|${query.trim().toLowerCase()}`;
  const known = remembered.get(key);
  if (known && Date.now() - known.at < DAY) return known.answer;

  const sources: SuggestSource[] = options.only ? [options.only] : ["google", "bing"];
  for (const source of sources) {
    const suggestions = await ask(source, query, country);
    if (!suggestions) continue;
    const answer: SuggestAnswer = { suggestions, from: source };
    if (remembered.size >= MAX_REMEMBERED) {
      remembered.delete(remembered.keys().next().value as string);
    }
    remembered.set(key, { at: Date.now(), answer });
    return answer;
  }
  return { suggestions: [], from: null };
}

/** What to say when nobody answered. */
export const SUGGESTIONS_REFUSED =
  "Google and Bing are not answering suggestion requests from this computer right now, usually because too many were sent in a short time. Wait about half an hour and try again.";
