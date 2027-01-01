import { getSetting } from "./settings-store";
import { psiBodyFailure, psiHttpFailure, psiNetworkFailure } from "./psi-error";
import type { CruxField } from "./crux-field";

/**
 * PageSpeed Insights API — free, 25,000 requests/day. The user can paste a
 * key in Settings, or set PAGESPEED_API_KEY env var, or skip entirely (the
 * API works without a key, just rate-limited).
 */

export type CwvScanResult = {
  ok: boolean;
  url: string;
  strategy: "mobile" | "desktop";
  performance: number | null;
  accessibility: number | null;
  bestPractices: number | null;
  seo: number | null;
  lcpMs: number | null;
  inpMs: number | null;
  field: CruxField | null;
  cls: number | null;
  ttfbMs: number | null;
  fcpMs: number | null;
  tbtMs: number | null;
  opportunities: {
    id: string;
    title: string;
    savingsMs: number | null;
    description: string;
  }[];
  /** Resource-byte breakdown (from Lighthouse 'resource-summary' audit). */
  bytesByType?: {
    document?: number;
    stylesheet?: number;
    script?: number;
    image?: number;
    font?: number;
    other?: number;
  };
  totalBytes?: number;
  requestCount?: number;
  overall: "pass" | "needs_improvement" | "fail" | null;
  error?: string;
};

export async function getPageSpeedKey(): Promise<string | null> {
  const fromDb = await getSetting<string>("api.pagespeed");
  if (fromDb && fromDb.length > 0) return fromDb;
  return process.env.PAGESPEED_API_KEY ?? null;
}

const empty = (url: string, strategy: "mobile" | "desktop"): CwvScanResult => ({
  ok: false,
  url,
  strategy,
  performance: null,
  accessibility: null,
  bestPractices: null,
  seo: null,
  lcpMs: null,
  inpMs: null,
  field: null,
  cls: null,
  ttfbMs: null,
  fcpMs: null,
  tbtMs: null,
  opportunities: [],
  overall: null,
});

export async function scanCwv(opts: {
  url: string;
  strategy?: "mobile" | "desktop";
}): Promise<CwvScanResult> {
  const strategy = opts.strategy ?? "mobile";
  const out = empty(opts.url, strategy);

  const key = await getPageSpeedKey();
  const endpoint = new URL(
    "https://www.googleapis.com/pagespeedonline/v5/runPagespeed",
  );
  endpoint.searchParams.set("url", opts.url);
  endpoint.searchParams.set("strategy", strategy);
  for (const cat of ["performance", "accessibility", "best-practices", "seo"]) {
    endpoint.searchParams.append("category", cat);
  }
  if (key) endpoint.searchParams.set("key", key);

  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), 90_000);

  let res: Response;
  try {
    res = await fetch(endpoint.toString(), {
      signal: controller.signal,
      headers: { accept: "application/json" },
    });
  } catch (err) {
    out.error = psiNetworkFailure(err).message;
    clearTimeout(t);
    return out;
  } finally {
    clearTimeout(t);
  }

  if (!res.ok) {
    // Was `PageSpeed API ${res.status}`, which told the reader a number
    // and nothing they could act on. The commonest value by far is 429 —
    // Google's keyless quota, shared by every install — and the fix is a
    // free key the message never mentioned.
    const body = await res.text().catch(() => "");
    out.error = psiHttpFailure(res.status, body).message;
    return out;
  }

  type Experience = {
    origin_fallback?: boolean;
    originFallback?: boolean;
    metrics?: Record<string, { percentile?: number }>;
  };

  type PsiResponse = {
    error?: { code?: number; message?: string };
    lighthouseResult?: {
      runtimeError?: { code?: string };
      categories?: Record<string, { score: number | null }>;
      audits?: Record<
        string,
        {
          numericValue?: number;
          displayValue?: string;
          title?: string;
          description?: string;
          details?: {
            overallSavingsMs?: number;
            items?: {
              resourceType?: string;
              transferSize?: number;
              requestCount?: number;
            }[];
          };
        }
      >;
    };
    loadingExperience?: Experience;
    originLoadingExperience?: Experience;
  };

  const data: PsiResponse | null = await res.json().catch(() => null);
  if (data?.error || data?.lighthouseResult?.runtimeError) {
    out.error = psiBodyFailure(data).message;
    return out;
  }
  const cats = data?.lighthouseResult?.categories ?? {};
  const audits = data?.lighthouseResult?.audits ?? {};
  out.performance = lighthouseScore(cats.performance?.score);
  if (out.performance === null) {
    out.error = "PageSpeed returned no performance measurement.";
    return out;
  }
  out.accessibility = lighthouseScore(cats.accessibility?.score);
  out.bestPractices = lighthouseScore(cats["best-practices"]?.score);
  out.seo = lighthouseScore(cats.seo?.score);

  // Resource-summary audit: per-type byte weight + total
  const rsItems = (audits["resource-summary"]?.details?.items ?? []) as {
    resourceType?: string;
    transferSize?: number;
    requestCount?: number;
  }[];
  if (rsItems.length > 0) {
    const bytes: NonNullable<CwvScanResult["bytesByType"]> = {};
    let total = 0;
    let reqs = 0;
    for (const item of rsItems) {
      const t = item.resourceType ?? "";
      const sz = item.transferSize ?? 0;
      const rc = item.requestCount ?? 0;
      if (t === "document") bytes.document = (bytes.document ?? 0) + sz;
      else if (t === "stylesheet")
        bytes.stylesheet = (bytes.stylesheet ?? 0) + sz;
      else if (t === "script") bytes.script = (bytes.script ?? 0) + sz;
      else if (t === "image") bytes.image = (bytes.image ?? 0) + sz;
      else if (t === "font") bytes.font = (bytes.font ?? 0) + sz;
      else if (t === "other" || t === "media")
        bytes.other = (bytes.other ?? 0) + sz;
      if (t === "total") {
        total = sz;
        reqs = rc;
      }
    }
    out.bytesByType = bytes;
    out.totalBytes = total;
    out.requestCount = reqs;
  }

  out.lcpMs = round(audits["largest-contentful-paint"]?.numericValue);
  const clsRaw = audits["cumulative-layout-shift"]?.numericValue;
  out.cls = typeof clsRaw === "number" ? Math.round(clsRaw * 100) : null;
  out.ttfbMs = round(audits["server-response-time"]?.numericValue);
  out.fcpMs = round(audits["first-contentful-paint"]?.numericValue);
  out.tbtMs = round(audits["total-blocking-time"]?.numericValue);

  // Opportunities — biggest savings first
  const oppKeys = [
    "render-blocking-resources",
    "uses-optimized-images",
    "modern-image-formats",
    "uses-text-compression",
    "uses-rel-preconnect",
    "uses-rel-preload",
    "unused-css-rules",
    "unused-javascript",
    "efficient-animated-content",
    "duplicated-javascript",
    "legacy-javascript",
    "third-party-summary",
    "non-composited-animations",
    "unminified-css",
    "unminified-javascript",
    "uses-responsive-images",
  ];
  out.opportunities = oppKeys
    .map((k) => {
      const a = audits[k];
      if (!a || !a.title) return null;
      const ms = a.details?.overallSavingsMs ?? 0;
      if (ms < 50) return null;
      return {
        id: k,
        title: a.title,
        savingsMs: typeof ms === "number" ? Math.round(ms) : null,
        description: (a.description ?? "").replace(/\[.+?\]\(.+?\)/g, "").trim(),
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => (b.savingsMs ?? 0) - (a.savingsMs ?? 0))
    .slice(0, 8);

  // Prefer even partial URL data. Never fill gaps from another population.
  const page = data?.loadingExperience;
  const fallback = page?.origin_fallback || page?.originFallback;
  out.field =
    (!fallback && readField(page?.metrics, "url")) ||
    readField(data?.originLoadingExperience?.metrics, "origin") ||
    (fallback && readField(page?.metrics, "origin")) ||
    { scope: "none" };
  if (out.field.scope === "url") {
    const { lcpMs, inpMs, cls } = out.field;
    out.inpMs = inpMs;
    out.overall = verdict(lcpMs, inpMs, cls);
  }
  out.ok = true;
  return out;
}

export function lighthouseScore(
  s: number | null | undefined,
): number | null {
  if (typeof s !== "number" || !Number.isFinite(s) || s < 0 || s > 1)
    return null;
  return Math.round(s * 100);
}

function round(v: number | undefined): number | null {
  return typeof v === "number" && Number.isFinite(v) && v >= 0
    ? Math.round(v)
    : null;
}

function readField(
  metrics: Record<string, { percentile?: number }> | undefined,
  scope: "url" | "origin",
): CruxField | null {
  if (!metrics) return null;
  const p75 = (key: string) => round(metrics[key]?.percentile);
  const lcpMs = p75("LARGEST_CONTENTFUL_PAINT_MS");
  const inpMs =
    p75("INTERACTION_TO_NEXT_PAINT") ?? p75("INTERACTION_TO_NEXT_PAINT_MS");
  const cls = p75("CUMULATIVE_LAYOUT_SHIFT_SCORE");
  return lcpMs === null && inpMs === null && cls === null
    ? null
    : { scope, lcpMs, inpMs, cls };
}

function verdict(
  lcp: number | null,
  inp: number | null,
  cls: number | null,
): CwvScanResult["overall"] {
  if (lcp === null || inp === null || cls === null) return null;
  /* PSI reports CrUX CLS in hundredths. */
  if (lcp > 4000 || inp > 500 || cls > 25) return "fail";
  return lcp <= 2500 && inp <= 200 && cls <= 10
    ? "pass"
    : "needs_improvement";
}
