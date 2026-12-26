import { checkOnGoogle } from "./rank-checker";

/**
 * Local rank tracker — runs a rank check with city-level location intent
 * by including the city name in the query and using Google's `gl=` country
 * targeting. Returns position + the actual URL ranking + map-pack presence.
 *
 * For true precise city-level (uule encoding), upgrade later — this version
 * gets you 90% of the way for "where do we rank in Chicago vs LA" workflows.
 */

export type LocalRankResult = {
  query: string;
  city: string;
  domain: string;
  position: number | null;
  resultUrl: string | null;
  resultsScanned: number;
  mapPackPresent: boolean;
  error?: string;
};

function normalizeDomain(input: string): string {
  return input
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .replace(/\/.*$/, "")
    .toLowerCase();
}

/** Three pages: eight cities at once is already a lot to ask of Google. */
const PAGES_PER_CITY = 3;

export async function checkLocalRank(opts: {
  query: string;
  city: string;
  domain: string;
  country?: string;
}): Promise<LocalRankResult> {
  const country = (opts.country ?? "US").toUpperCase();
  const domain = normalizeDomain(opts.domain);

  let mapPackPresent = false;
  const read = await checkOnGoogle(
    opts.query,
    domain,
    false,
    { country, city: opts.city },
    "desktop",
    {
      maxPages: PAGES_PER_CITY,
      onFirstPage: async (page) => {
        mapPackPresent = await page
          .evaluate(() =>
            Boolean(
              document.querySelector(
                "[data-attrid*='Places'], [aria-label*='map'], div[role='complementary'] [data-attrid*='Local']",
              ),
            ),
          )
          .catch(() => false);
      },
    },
  ).catch((err: unknown) => ({
    position: null,
    url: null,
    resultsScanned: 0,
    error: (err as Error).message,
  }));

  return {
    query: opts.query,
    city: opts.city,
    domain,
    position: read.position,
    resultUrl: read.url,
    resultsScanned: read.resultsScanned,
    mapPackPresent,
    ...(read.error ? { error: read.error } : {}),
  };
}
