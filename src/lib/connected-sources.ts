import { getSetting } from "./settings-store";
import { listGscProperties } from "./google-oauth";
import { getBingApiKey } from "./bing-webmaster";
import { getYandexToken } from "./yandex-webmaster";
import { getYouTubeApiKey } from "./youtube-research";
import { getPageSpeedKey } from "./pagespeed";
import { getBraveApiKey, getSearxngUrl } from "./serp";
import type { AccountId, ConnectedSources, SearchNeed } from "./tool-needs";

/**
 * Does this source actually answer?
 *
 * Being set up is not enough. A Google account with no properties leaves
 * every Search Console tool empty, and the Docker setup always carries a
 * SearXNG address whether or not SearXNG is running. Finding out takes a
 * request, and this runs for the menu on every page, so each answer is
 * kept for a few minutes and never holds a page up for long.
 */
const WAIT_MS = 2_000;
const cache = new Map<string, { at: number; ok: boolean }>();

async function works(
  key: string,
  ttlMs: number,
  probe: () => Promise<boolean>,
): Promise<boolean> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.ok;
  const check = probe()
    .catch(() => false)
    .then((ok) => {
      cache.set(key, { at: Date.now(), ok });
      return ok;
    });
  // Too slow to know yet: it is set up, so assume it works. The check
  // finishes by itself and the next page has the real answer.
  const slow = new Promise<boolean>((r) => setTimeout(() => r(true), WAIT_MS));
  return Promise.race([check, slow]);
}

const GOOGLE_TTL_MS = 10 * 60_000;
/** Shorter: these are programs people start and stop. */
const LOCAL_TTL_MS = 60_000;

async function searchConsoleHasSites(): Promise<boolean> {
  const token = await getSetting<string>("google.refresh_token");
  if (!token) return false;
  return works(`gsc:${token}`, GOOGLE_TTL_MS, async () => {
    return (await listGscProperties()).length > 0;
  });
}

/** Any reply at all means something is running there. */
async function answers(base: string | null | undefined, path: string) {
  const url = base?.trim().replace(/\/+$/, "");
  if (!url) return false;
  return works(url, LOCAL_TTL_MS, async () => {
    await fetch(`${/^https?:/i.test(url) ? url : `https://${url}`}${path}`, {
      signal: AbortSignal.timeout(10_000),
    });
    return true;
  });
}

/** What this install can read right now, for tool-needs.ts to match against. */
export async function getConnectedSources(): Promise<ConnectedSources> {
  const [gsc, google, bing, yandex, youtube, googleKey, searxng, brave, ownChrome, proxies] =
    await Promise.all([
      searchConsoleHasSites(),
      getSetting<string>("google.refresh_token"),
      getBingApiKey(),
      getYandexToken(),
      getYouTubeApiKey(),
      getPageSpeedKey(),
      getSearxngUrl().then((u) => answers(u, "/healthz")),
      getBraveApiKey(),
      getSetting<string>("browser.cdp_url").then((u) =>
        answers(u, "/json/version"),
      ),
      getSetting<string>("browser.proxies"),
    ]);

  const accounts: AccountId[] = [];
  if (gsc) accounts.push("gsc");
  if (google) accounts.push("gbp");
  if (bing) accounts.push("bing");
  if (yandex) accounts.push("yandex");
  if (youtube) accounts.push("youtube");
  if (googleKey) accounts.push("google-key");
  // "github" is never listed: that tool asks for its token each time and
  // does not store it.

  const search: SearchNeed[] = [];
  // Your own Chrome, or a proxy you added, is what gets past the block.
  const browser = Boolean(ownChrome || proxies?.trim());
  if (browser) search.push("google-page");
  if (browser || searxng || brave) search.push("results");
  if (browser || searxng || brave || gsc) search.push("ranks");

  return { accounts, search };
}
