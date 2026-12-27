"use server";

import { recordToolRun, type FindingDraft } from "@/lib/tool-findings";
import { capHtml } from "@/lib/html-text";
import { guardedFetch } from "@/lib/url-guard";
import { guardAction } from "@/lib/action-guard";
import { errorText } from "@/lib/network-error";

export type HreflangEntry = {
  lang: string;
  href: string;
  source: "html_link" | "http_header";
  status: "ok" | "warning" | "error";
  hint?: string;
};

export type HreflangResult =
  | {
      ok: true;
      url: string;
      finalUrl: string;
      entries: HreflangEntry[];
      issues: string[];
      hasXDefault: boolean;
      reciprocal: ReciprocalCheck[];
    }
  | { ok: false; error: string };

export type ReciprocalCheck = {
  url: string;
  reachable: boolean;
  pointsBack: boolean;
  langDeclared: string | null;
};

const VALID_LANG = /^([a-z]{2,3}(-[a-z]{4})?(-([a-z]{2}|\d{3}))?|x-default)$/i;

function normalize(input: string): string {
  return /^https?:\/\//i.test(input) ? input : `https://${input}`;
}

async function fetchHtml(url: string, timeoutMs = 12_000) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), timeoutMs);
  try {
    const res = await guardedFetch(url, {
      signal: c.signal,
      redirect: "follow",
      headers: {
        "user-agent":
          "Mozilla/5.0 (compatible; SeoToolBot/0.1; +https://localhost)",
      },
    });
    return {
      ok: res.ok,
      status: res.status,
      finalUrl: res.url,
      body: await res.text(),
      headers: res.headers,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      finalUrl: url,
      body: "",
      headers: new Headers(),
      // errorText, not `.message`: undici's failed fetch has the bare
      // message "fetch failed" and the real code on `err.cause`.
      error: errorText(err),
    };
  } finally {
    clearTimeout(t);
  }
}

function parseHtmlLinks(html: string): { lang: string; href: string }[] {
  const out: { lang: string; href: string }[] = [];
  const head = capHtml(html);
  const re =
    /<link\b[^>]*rel=["']alternate["'][^>]*hreflang=["']([^"']+)["'][^>]*href=["']([^"']+)["']/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(head))) {
    out.push({ lang: m[1].trim(), href: m[2].trim() });
  }
  // Also handle reversed attribute order
  const re2 =
    /<link\b[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["'][^>]*hreflang=["']([^"']+)["']/gi;
  while ((m = re2.exec(head))) {
    out.push({ lang: m[2].trim(), href: m[1].trim() });
  }
  return out;
}

function parseHttpLinkHeader(linkHeader: string | null): {
  lang: string;
  href: string;
}[] {
  if (!linkHeader) return [];
  const out: { lang: string; href: string }[] = [];
  // Format: <https://example.com>; rel="alternate"; hreflang="en"
  for (const part of linkHeader.split(/,(?=\s*<)/)) {
    const m = part.match(/<([^>]+)>/);
    if (!m) continue;
    const href = m[1];
    const lang = part.match(/hreflang\s*=\s*"([^"]+)"/i)?.[1];
    if (href && lang) out.push({ lang, href });
  }
  return out;
}

export async function checkHreflang(rawUrl: string): Promise<HreflangResult> {
  await guardAction("edit");
  if (!rawUrl?.trim()) return { ok: false, error: "URL is required" };
  const url = normalize(rawUrl.trim());

  const res = await fetchHtml(url);
  if (!res.ok) {
    // `(0)` is the status when nothing answered at all, which told the
    // reader nothing — fetchHtml had the reason in hand and this line
    // discarded it. On a client whose domain had stopped resolving this
    // printed "Couldn't fetch https://… (0)" every night for 67 days.
    return {
      ok: false,
      error: res.error
        ? `Couldn't fetch ${url}: ${res.error}`
        : `Couldn't fetch ${url} (HTTP ${res.status})`,
    };
  }

  const htmlLinks = parseHtmlLinks(res.body);
  const headerLinks = parseHttpLinkHeader(res.headers.get("link"));

  const entries: HreflangEntry[] = [];
  const seen = new Set<string>();

  function add(lang: string, href: string, source: HreflangEntry["source"]) {
    const key = `${lang}|${href}|${source}`;
    if (seen.has(key)) return;
    seen.add(key);
    let absHref = href;
    try {
      absHref = new URL(href, res.finalUrl).toString();
    } catch {
      // ignore
    }
    let status: HreflangEntry["status"] = "ok";
    let hint: string | undefined;
    if (!VALID_LANG.test(lang)) {
      status = "error";
      hint = "Invalid hreflang format. Use lang or lang-region (e.g. en, en-US).";
    }
    entries.push({ lang, href: absHref, source, status, hint });
  }

  for (const l of htmlLinks) add(l.lang, l.href, "html_link");
  for (const l of headerLinks) add(l.lang, l.href, "http_header");

  const issues: string[] = [];
  const hasXDefault = entries.some((e) => e.lang.toLowerCase() === "x-default");

  if (entries.length === 0) {
    issues.push(
      "No hreflang tags found. If this site has language/region variants, add them.",
    );
    const empty: HreflangResult = {
      ok: true,
      url,
      finalUrl: res.finalUrl,
      entries: [],
      issues,
      hasXDefault: false,
      reciprocal: [],
    };
    // Record the run even though there is nothing to report.
    //
    // This returned before reaching the recorder at the bottom, so a
    // monolingual site — which is most sites — produced a run that
    // succeeded and left no trace. The nightly sweep then showed the
    // check as having run while the history showed it never had, which
    // is the most confusing possible pair of facts.
    //
    // No findings: a site with no hreflang does not have an hreflang
    // problem, and saying otherwise on every monolingual site is how a
    // check trains people to ignore it.
    await recordToolRun({
      toolId: "hreflang",
      label: `${url} · no hreflang tags`,
      input: { url: rawUrl },
      result: empty,
      findings: [],
    });
    return empty;
  }

  if (!hasXDefault) {
    issues.push(
      "Missing x-default. Recommended as the fallback for unmatched locales.",
    );
  }

  // Self-reference check
  const selfReference = entries.find(
    (e) =>
      e.href === res.finalUrl ||
      e.href === res.finalUrl.replace(/\/$/, "") ||
      e.href + "/" === res.finalUrl,
  );
  if (!selfReference) {
    issues.push(
      "Page doesn't include a self-referencing hreflang. Each variant should reference itself.",
    );
  }

  // Duplicate language codes (different hrefs for the same lang)
  const langCounts = new Map<string, Set<string>>();
  for (const e of entries) {
    const set = langCounts.get(e.lang) ?? new Set();
    set.add(e.href);
    langCounts.set(e.lang, set);
  }
  for (const [lang, hrefs] of langCounts.entries()) {
    if (hrefs.size > 1) {
      issues.push(
        `Multiple hrefs for "${lang}". Each language should point to one URL.`,
      );
    }
  }

  // Reciprocal check — verify each variant points back at this URL
  const otherUrls = entries
    .map((e) => e.href)
    .filter((h, i, arr) => arr.indexOf(h) === i && h !== res.finalUrl)
    .slice(0, 6); // cap reciprocal checks

  const reciprocal: ReciprocalCheck[] = await Promise.all(
    otherUrls.map(async (other) => {
      const otherRes = await fetchHtml(other);
      if (!otherRes.ok) {
        return {
          url: other,
          reachable: false,
          pointsBack: false,
          langDeclared: null,
        };
      }
      const otherLinks = parseHtmlLinks(otherRes.body);
      const ours = otherLinks.find(
        (l) =>
          l.href === res.finalUrl ||
          l.href === url ||
          new URL(l.href, otherRes.finalUrl).toString() === res.finalUrl,
      );
      return {
        url: other,
        reachable: true,
        pointsBack: Boolean(ours),
        langDeclared: ours?.lang ?? null,
      };
    }),
  );

  for (const r of reciprocal) {
    if (r.reachable && !r.pointsBack) {
      issues.push(
        `${r.url} doesn't point back at this URL. Reciprocal links are required for hreflang.`,
      );
    }
  }

  const result: HreflangResult = {
    ok: true,
    url,
    finalUrl: res.finalUrl,
    entries,
    issues,
    hasXDefault,
    reciprocal,
  };
  await recordToolRun({
    toolId: "hreflang",
    label: `${url} · ${entries.length} entries · ${issues.length} issues`,
    input: { url: rawUrl },
    result,
    findings: hreflangFindings({ entries, hasXDefault, reciprocal }),
  });
  return result;
}

/**
 * The hreflang problems worth carrying past this page.
 *
 * Derived from the structured result rather than from the `issues`
 * strings above. Those strings carry counts and URLs that change between
 * runs, and a signature built from one would be a new finding every
 * time — something nobody could ever mark resolved.
 *
 * Not mapped for the agent. Hreflang is a claim about which page serves
 * which language, and getting it wrong sends the wrong country's
 * visitors to the wrong page. Which URL should be canonical for a locale
 * is a decision about the business, not a mechanical edit.
 */
function hreflangFindings(r: {
  entries: HreflangEntry[];
  hasXDefault: boolean;
  reciprocal: ReciprocalCheck[];
}): FindingDraft[] {
  // A site with no hreflang at all is not a site with an hreflang
  // problem. Most sites are monolingual and reporting this on every one
  // of them would train the reader to ignore the section.
  if (r.entries.length === 0) return [];

  const out: FindingDraft[] = [];

  if (!r.hasXDefault) {
    out.push({
      signature: "hreflang.no_x_default",
      title: "No x-default set for unmatched locales",
      severity: "low",
      category: "international",
      details:
        "x-default is what Google falls back to for a visitor whose language matches none " +
        "of the versions listed. Without it, that choice is made for you.",
    });
  }

  // The one that actually breaks hreflang. Google discards a cluster
  // whose members do not agree, so a single missing return link can
  // silently disable every alternate on the page.
  const oneWay = r.reciprocal.filter((x) => x.reachable && !x.pointsBack);
  if (oneWay.length > 0) {
    out.push({
      signature: "hreflang.not_reciprocal",
      title: `${oneWay.length} alternate${oneWay.length === 1 ? " does" : "s do"} not link back`,
      severity: "high",
      category: "international",
      details:
        "Hreflang has to be mutual. Google ignores a set whose members disagree, so these " +
        `alternates currently do nothing: ${oneWay.slice(0, 6).map((x) => x.url).join(", ")}` +
        (oneWay.length > 6 ? ` and ${oneWay.length - 6} more.` : "."),
    });
  }

  const unreachable = r.reciprocal.filter((x) => !x.reachable);
  if (unreachable.length > 0) {
    out.push({
      signature: "hreflang.unreachable_alternate",
      title: `${unreachable.length} alternate URL${unreachable.length === 1 ? "" : "s"} could not be fetched`,
      severity: "medium",
      category: "international",
      details:
        "An alternate that does not load cannot be indexed, so the visitors it was meant " +
        `for land on the wrong version: ${unreachable.slice(0, 6).map((x) => x.url).join(", ")}` +
        (unreachable.length > 6 ? ` and ${unreachable.length - 6} more.` : "."),
    });
  }

  return out;
}
