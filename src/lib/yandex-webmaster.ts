/**
 * Yandex Webmaster API v4: how a verified site does in Yandex search.
 *
 * Docs: https://yandex.com/dev/webmaster/doc/en/
 *
 * Read-only by construction: every call here is a GET, and the setup asks
 * for the `webmaster:hostinfo` permission alone. Kept apart from Search
 * Console data on purpose. The two engines measure different audiences,
 * so nothing here is ever added to or averaged with a Google number.
 *
 * Written from the published docs and their example replies. The parsers
 * tolerate what those docs contradict themselves on (`count` as a string,
 * dates with or without a time).
 */
import { decrypt, encrypt } from "./crypto";
import { deleteSetting, getSetting, setSetting } from "./settings-store";

const BASE = "https://api.webmaster.yandex.net/v4";
const TIMEOUT_MS = 30_000;

export async function getYandexToken(): Promise<string | null> {
  const saved = await getSetting<string>("yandex.oauth_token");
  return saved ? decrypt(saved) : null;
}

export async function saveYandexToken(token: string | null): Promise<void> {
  if (token) await setSetting("yandex.oauth_token", encrypt(token));
  else await deleteSetting("yandex.oauth_token");
}

/**
 * The token out of whatever was pasted.
 *
 * Yandex shows it on a page and also puts it in the address bar, so people
 * paste either the token or the whole address.
 */
export function readPastedToken(raw: string): string | null {
  const text = raw.trim().replace(/^OAuth\s+/i, "");
  const token = text.match(/access_token=([^&\s]+)/)?.[1] ?? text;
  return /^[\w.~+/=-]{10,}$/.test(token) ? token : null;
}

/** One message per cause, naming what to do about it. */
export function describeYandexError(status: number, body: unknown): string {
  const b = (body ?? {}) as { error_code?: unknown; error_message?: unknown };
  const code = typeof b.error_code === "string" ? b.error_code : "";
  switch (code) {
    case "INVALID_OAUTH_TOKEN":
      return "Yandex didn't accept the token. Tokens last about six months: disconnect, then get a new one.";
    case "ACCESS_FORBIDDEN":
      return "This token isn't allowed to read Webmaster data. Create it again with the webmaster:hostinfo permission ticked.";
    case "HOST_NOT_VERIFIED":
      return "This site isn't verified in Yandex Webmaster yet. Verify it there first.";
    case "HOST_NOT_FOUND":
      return "This site isn't in your Yandex Webmaster account.";
    case "HOST_NOT_INDEXED":
    case "HOST_NOT_LOADED":
      return "Yandex has no data for this site yet. New sites can take a while to appear.";
    case "QUOTA_EXCEEDED":
    case "TOO_MANY_REQUESTS_ERROR":
      return "Yandex's request limit for today is used up. Try again tomorrow.";
  }
  if (status === 401) {
    return "Yandex didn't accept the token. Disconnect, then get a new one.";
  }
  const detail = typeof b.error_message === "string" ? b.error_message : code;
  return `Yandex answered with error ${status}${detail ? `: ${detail}` : ""}.`;
}

async function yandexGet(token: string, path: string): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      headers: { accept: "application/json", authorization: `OAuth ${token}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new Error("Couldn't reach Yandex. Check your connection and try again.");
  }
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new Error(describeYandexError(res.status, body));
  if (!body || typeof body !== "object") {
    throw new Error("Yandex sent a reply this tool couldn't read.");
  }
  return body;
}

// ---------------------------------------------------------------- parsing

const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" ? (v as Record<string, unknown>) : {};
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
/** Null rather than 0 when absent: "not reported" is not "none". */
function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
const day = (v: unknown): string | null => str(v).slice(0, 10) || null;

export type YandexSite = { id: string; url: string; verified: boolean };

export function parseYandexSites(body: unknown): YandexSite[] {
  return arr(obj(body).hosts).flatMap((h) => {
    const r = obj(h);
    const id = str(r.host_id);
    if (!id) return [];
    return [
      {
        id,
        url: str(r.unicode_host_url) || str(r.ascii_host_url) || id,
        verified: r.verified === true,
      },
    ];
  });
}

export type YandexQuery = {
  query: string;
  clicks: number | null;
  impressions: number | null;
  /** 0 to 1. Null when there were no impressions to divide by. */
  ctr: number | null;
  position: number | null;
};

export type YandexQueries = {
  rows: YandexQuery[];
  /** The dates Yandex says it used, which may not be the ones asked for. */
  from: string | null;
  to: string | null;
};

export function parseYandexQueries(body: unknown): YandexQueries {
  const b = obj(body);
  return {
    from: day(b.date_from),
    to: day(b.date_to),
    rows: arr(b.queries).flatMap((q) => {
      const r = obj(q);
      const query = str(r.query_text);
      if (!query) return [];
      const i = obj(r.indicators);
      const clicks = num(i.TOTAL_CLICKS);
      const impressions = num(i.TOTAL_SHOWS);
      return [
        {
          query,
          clicks,
          impressions,
          ctr: clicks !== null && impressions ? clicks / impressions : null,
          position: num(i.AVG_SHOW_POSITION),
        },
      ];
    }),
  };
}

export type YandexSummary = {
  pagesInSearch: number | null;
  pagesExcluded: number | null;
  /** Yandex's own site quality score. */
  sqi: number | null;
};

export function parseYandexSummary(body: unknown): YandexSummary {
  const b = obj(body);
  return {
    pagesInSearch: num(b.searchable_pages_count),
    pagesExcluded: num(b.excluded_pages_count),
    sqi: num(b.sqi),
  };
}

const PROBLEMS: Record<string, string> = {
  DISALLOWED_IN_ROBOTS: "robots.txt blocks the whole site",
  DNS_ERROR: "Yandex can't find the site's address (DNS error)",
  MAIN_PAGE_ERROR: "The homepage returns an error",
  THREATS: "Yandex found a security problem or a rule violation",
  SLOW_AVG_RESPONSE_TIME: "The server responds slowly",
  SSL_CERTIFICATE_ERROR: "The security certificate is set up wrongly",
  BAD_ADVERTISEMENT: "Some ads don't meet the rules Yandex follows",
  DOCUMENTS_MISSING_DESCRIPTION: "Many pages have no meta description",
  DOCUMENTS_MISSING_TITLE: "Many pages have no title",
  ERROR_IN_ROBOTS_TXT: "robots.txt has errors",
  ERRORS_IN_SITEMAPS: "The sitemap has errors",
  MAIN_MIRROR_IS_NOT_HTTPS: "The main version of the site isn't HTTPS",
  MAIN_PAGE_REDIRECTS: "The homepage redirects to another site",
  NO_METRIKA_COUNTER_CRAWL_ENABLED: "Crawling through Yandex Metrica is off",
  NO_ROBOTS_TXT: "No robots.txt found",
  NO_SITEMAPS: "No sitemap found",
  NO_SITEMAP_MODIFICATIONS: "The sitemap hasn't been updated for a long time",
  NON_WORKING_VIDEO: "Some videos can't be shown in search",
  SOFT_404: "Missing pages don't return a 404 status",
  TOO_MANY_DOMAINS_ON_SEARCH: "Subdomains of the site appear in search",
  TOO_MANY_PAGE_DUPLICATES: "Many pages are duplicates",
  FAVICON_PROBLEM: "The site icon is missing or can't be loaded",
  INCOMPLETE_SPRAV_COMPANY_PROFILE: "The Yandex Business profile is incomplete",
  NO_CHATS: "Chat in Yandex search isn't connected",
  NO_METRIKA_COUNTER: "Yandex Metrica isn't connected",
  NO_REGIONS: "No region is set for the site",
  NOT_IN_SPRAV: "The business isn't listed in Yandex Business",
  NOT_MOBILE_FRIENDLY: "The site isn't mobile-friendly",
};

const SEVERITY = ["FATAL", "CRITICAL", "POSSIBLE_PROBLEM", "RECOMMENDATION"] as const;
const SEVERITY_LABEL: Record<string, string> = {
  FATAL: "Fatal",
  CRITICAL: "Critical",
  POSSIBLE_PROBLEM: "Possible problem",
  RECOMMENDATION: "Recommendation",
};

export type YandexProblem = { code: string; label: string; severity: string };

/** Only what is present now. Yandex lists absent and unknown ones as well. */
export function parseYandexProblems(body: unknown): YandexProblem[] {
  const rank = (s: string) => {
    const i = (SEVERITY as readonly string[]).indexOf(s);
    return i < 0 ? SEVERITY.length : i;
  };
  return Object.entries(obj(obj(body).problems))
    .map(([code, v]) => ({ code, ...obj(v) }) as Record<string, unknown> & { code: string })
    .filter((p) => p.state === "PRESENT")
    .sort((a, b) => rank(str(a.severity)) - rank(str(b.severity)))
    .map((p) => ({
      code: p.code,
      label: PROBLEMS[p.code] ?? p.code.toLowerCase().replace(/_/g, " "),
      severity: SEVERITY_LABEL[str(p.severity)] ?? "Unknown",
    }));
}

export type YandexSitemap = {
  url: string;
  errors: number | null;
  urls: number | null;
  lastRead: string | null;
};

export function parseYandexSitemaps(body: unknown): YandexSitemap[] {
  return arr(obj(body).sitemaps).flatMap((s) => {
    const r = obj(s);
    const url = str(r.sitemap_url);
    if (!url) return [];
    return [
      {
        url,
        errors: num(r.errors_count),
        urls: num(r.urls_count),
        lastRead: day(r.last_access_date),
      },
    ];
  });
}

// ---------------------------------------------------------------- calls

async function connect(): Promise<{ token: string; user: string }> {
  const token = await getYandexToken();
  if (!token) throw new Error("Yandex isn't connected yet.");
  const id = num(obj(await yandexGet(token, "/user")).user_id);
  if (id === null) throw new Error("Yandex didn't say whose account this is.");
  return { token, user: `/user/${id}` };
}

export async function listYandexSites(): Promise<YandexSite[]> {
  const { token, user } = await connect();
  return parseYandexSites(await yandexGet(token, `${user}/hosts`));
}

/** One part of the page. Its failure must not hide the others. */
export type Part<T> = { ok: true; data: T } | { ok: false; error: string };

export type YandexReport = {
  summary: Part<YandexSummary>;
  queries: Part<YandexQueries>;
  problems: Part<YandexProblem[]>;
  sitemaps: Part<YandexSitemap[]>;
};

export async function getYandexReport(opts: {
  hostId: string;
  /** Days back from today. Null leaves it to Yandex: the last week. */
  days: number | null;
  now?: Date;
}): Promise<YandexReport> {
  // It goes into the request path, so it has to look like a host id.
  if (!/^https?:[^/?#\s]+:\d+$/.test(opts.hostId)) {
    throw new Error("Pick a site from the list.");
  }
  const { token, user } = await connect();
  const host = `${user}/hosts/${opts.hostId}`;

  const qs = new URLSearchParams({ order_by: "TOTAL_SHOWS", limit: "100" });
  for (const i of ["TOTAL_SHOWS", "TOTAL_CLICKS", "AVG_SHOW_POSITION"]) {
    qs.append("query_indicator", i);
  }
  if (opts.days !== null) {
    const to = opts.now ?? new Date();
    const from = new Date(to.getTime() - opts.days * 86_400_000);
    qs.set("date_from", from.toISOString().slice(0, 10));
    qs.set("date_to", to.toISOString().slice(0, 10));
  }

  const part = async <T>(path: string, parse: (b: unknown) => T): Promise<Part<T>> => {
    try {
      return { ok: true, data: parse(await yandexGet(token, `${host}${path}`)) };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  };

  const [summary, queries, problems, sitemaps] = await Promise.all([
    part("/summary", parseYandexSummary),
    part(`/search-queries/popular?${qs}`, parseYandexQueries),
    part("/diagnostics", parseYandexProblems),
    part("/sitemaps?limit=100", parseYandexSitemaps),
  ]);
  return { summary, queries, problems, sitemaps };
}
