/**
 * What a tool needs before it can give a real answer, besides AI.
 *
 * Two kinds. An ACCOUNT tool reads data only you can grant (Search
 * Console, Bing…): it stays listed, folded into one "Needs an account"
 * section. A SEARCH tool reads live search results, and a computer with
 * no working search source gets a CAPTCHA instead of an answer: it is
 * not listed until a source is set up. The pages themselves always open.
 *
 * One table, read by the tools grid, the menu, cmd-K, the recent-tools
 * rail and the per-client rail. Client-safe: no database here, see
 * connected-sources.ts for what is actually connected.
 */

export type AccountId =
  | "gsc"
  | "gbp"
  | "bing"
  | "yandex"
  | "youtube"
  | "google-key"
  | "github";

export const ACCOUNTS: Record<AccountId, { label: string; href: string }> = {
  gsc: { label: "Google Search Console", href: "/settings/google" },
  gbp: { label: "Google Business Profile", href: "/settings/google" },
  bing: { label: "Bing Webmaster Tools", href: "/tools/bing" },
  yandex: { label: "Yandex Webmaster", href: "/tools/yandex" },
  youtube: { label: "A free YouTube key", href: "/tools/youtube" },
  "google-key": { label: "A free Google API key", href: "/settings/google#speed-key" },
  github: { label: "A GitHub token", href: "/tools/github-pr" },
};

/**
 * Which kind of live search result a tool reads.
 *
 *  - results:     a ranked list of pages. Any search source will do.
 *  - google-page: what Google's own page shows (AI Overview, brand panel).
 *                 Only a browser Google trusts can see that.
 *  - ranks:       rank checks, which Search Console can also answer.
 */
export type SearchNeed = "results" | "google-page" | "ranks";

const ACCOUNT_TOOLS: Record<string, AccountId> = {
  "/tools/traffic-drop": "gsc",
  "/tools/cannibalization": "gsc",
  "/tools/branded-split": "gsc",
  "/tools/gsc-coverage": "gsc",
  "/content-gap": "gsc",
  "/landing-perf": "gsc",
  "/meta-rewrite": "gsc",
  "/cannibalization": "gsc",
  "/tools/gbp-reply": "gbp",
  "/tools/bing": "bing",
  "/tools/yandex": "yandex",
  "/tools/youtube": "youtube",
  "/tools/crux": "google-key",
  "/tools/github-pr": "github",
};

const SEARCH_TOOLS: Record<string, SearchNeed> = {
  "/tools/content-grader": "results",
  "/tools/keyword-difficulty": "results",
  "/tools/rank-where": "results",
  "/tools/refresh": "results",
  "/tools/backlink-discovery": "results",
  "/tools/link-intersect": "results",
  "/tools/serp-features": "google-page",
  "/brand-serp": "google-page",
  "/knowledge-panel": "google-page",
  "/tools/serp-volatility": "ranks",
  "/local-rank": "google-page",
  "/local-grid": "google-page",
};

export type ConnectedSources = {
  accounts: readonly AccountId[];
  search: readonly SearchNeed[];
};

/** Nothing connected: what a fresh install has. */
export const NO_SOURCES: ConnectedSources = { accounts: [], search: [] };

const routeOf = (href: string) => href.split(/[?#]/)[0].replace(/\/$/, "");

/** The account this tool is waiting for, or null when it can run. */
export function missingAccount(
  href: string,
  connected: ConnectedSources,
): AccountId | null {
  const need = ACCOUNT_TOOLS[routeOf(href)];
  return need && !connected.accounts.includes(need) ? need : null;
}

/** True when this tool reads live search results and nothing can supply them. */
export function isHiddenSearchTool(
  href: string,
  connected: ConnectedSources,
): boolean {
  const need = SEARCH_TOOLS[routeOf(href)];
  return need !== undefined && !connected.search.includes(need);
}

/** Every route in the two tables, so a test can check they still exist. */
export const TOOLS_WITH_NEEDS: readonly string[] = [
  ...Object.keys(ACCOUNT_TOOLS),
  ...Object.keys(SEARCH_TOOLS),
];
