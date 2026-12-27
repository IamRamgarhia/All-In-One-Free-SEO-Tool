"use server";

import { decodeEntities, capHtml, tidyHtml } from "@/lib/html-text";
import { sitemapUrls } from "@/lib/internal-link-graph";
import { phrasePattern } from "@/lib/keyword-relevance";
import { recordToolRun, type FindingDraft } from "@/lib/tool-findings";
import { guardedFetch } from "@/lib/url-guard";
import { guardAction } from "@/lib/action-guard";

const UA =
  "Mozilla/5.0 (compatible; SeoToolBot/0.1; +https://localhost) InternalLinker";

export type LinkSuggestion = {
  fromUrl: string;
  fromTitle: string;
  matchedPhrase: string;
  /** Section / paragraph context where the phrase appears. */
  context: string;
  /** Whether this page already links to the target. */
  alreadyLinks: boolean;
};

export type InternalLinkResult =
  | {
      ok: true;
      targetUrl: string;
      targetKeyword: string;
      pagesScanned: number;
      suggestions: LinkSuggestion[];
    }
  | { ok: false; error: string };

async function fetchText(url: string, timeoutMs = 12_000): Promise<string | null> {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), timeoutMs);
  try {
    const res = await guardedFetch(url, {
      signal: c.signal,
      headers: { "user-agent": UA, accept: "text/html" },
    });
    if (!res.ok) return null;
    // A sitemap or a picture is not a page anyone can put a link on.
    if (!/html/i.test(res.headers.get("content-type") ?? "text/html")) return null;
    return tidyHtml(capHtml(await res.text()));
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

function extractTitle(html: string): string {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return decodeEntities(m?.[1] ?? "").trim();
}

function extractInternalLinks(html: string, base: string): string[] {
  const baseHost = new URL(base).hostname;
  const hrefs = [
    ...html.matchAll(/<a\s+[^>]*href=(?:"([^"]*)"|'([^']*)')/gi),
  ]
    .map((m) => m[1] ?? m[2])
    .filter(Boolean);
  const out = new Set<string>();
  for (const href of hrefs) {
    if (!href || href.startsWith("#") || href.startsWith("javascript:")) {
      continue;
    }
    try {
      const u = new URL(href, base);
      if (u.protocol !== "http:" && u.protocol !== "https:") continue;
      if (u.hostname.replace(/^www\./, "") !== baseHost.replace(/^www\./, "")) continue;
      // Strip fragment, normalize trailing slash
      u.hash = "";
      out.add(u.toString());
    } catch {
      // ignore
    }
  }
  return Array.from(out);
}

/**
 * The page's own words. A keyword in the menu is on every page of the
 * site and is not a place to put a link.
 */
function strip(html: string): string {
  return decodeEntities(
    html
      .replace(/<head\b[\s\S]*?<\/head>/i, " ")
      .replace(/<(script|style|noscript|svg|nav|header|footer|aside|form)\b[\s\S]*?<\/\1>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim();
}

function findPhraseContext(
  text: string,
  phrase: string,
  contextChars = 90,
): string | null {
  const m = text.match(phrasePattern(phrase));
  if (!m || m.index === undefined) return null;
  const start = Math.max(0, m.index - contextChars);
  const end = Math.min(text.length, m.index + m[0].length + contextChars);
  let snippet = text.slice(start, end);
  if (start > 0) snippet = "…" + snippet;
  if (end < text.length) snippet = snippet + "…";
  return snippet;
}

function pageLinksTo(html: string, target: string, base: string): boolean {
  const links = extractInternalLinks(html, base);
  return links.some((l) => bare(l) === bare(target));
}

/** One spelling per page: http, www and a last slash do not make another. */
function bare(url: string): string {
  return url.replace(/^https?:\/\/(?:www\.)?/i, "").replace(/#.*$/, "").replace(/\/$/, "");
}

/**
 * One finding: this page has internal links available that nobody made.
 *
 * Keyed on the target URL rather than on each suggestion, because the
 * suggestions themselves change every run — a page gets rewritten, a
 * phrase moves — and a signature that changes is one nobody can ever
 * mark resolved. The stable fact is "this page is under-linked for this
 * keyword", and it stops being true when the links exist.
 *
 * Not mapped for the agent. Placing a link inside someone's prose is a
 * judgement about that sentence, and the plugin's write_internal_links
 * capability exists but nothing plans it precisely because "insert a
 * link somewhere in this paragraph" is not a mechanical edit.
 */
function linkFindings(
  targetUrl: string,
  keyword: string,
  available: number,
): FindingDraft[] {
  if (available === 0) return [];
  return [
    {
      signature: `internal-linking.unlinked.${targetUrl}`,
      title: `${available} page${available === 1 ? "" : "s"} could link to this one and do not`,
      severity: available >= 5 ? "medium" : "low",
      category: "internal-linking",
      details:
        `Pages on this site already mention "${keyword}" without linking to ${targetUrl}. ` +
        "Internal links are the cheapest ranking signal there is — they need no outreach and " +
        "no permission, and they tell Google which page is the one about this topic.",
    },
  ];
}

export async function suggestInternalLinks(input: {
  targetUrl: string;
  targetKeyword: string;
  /** How many internal pages to crawl from the target's site. Default 25. */
  limit?: number;
  clientId?: number | null;
}): Promise<InternalLinkResult> {
  await guardAction("edit", input?.clientId);
  const target = input.targetUrl.trim();
  const keyword = input.targetKeyword.trim();
  if (!target || !keyword) {
    return { ok: false, error: "Both target URL and keyword required" };
  }
  let parsedTarget: URL;
  try {
    parsedTarget = new URL(
      /^https?:\/\//i.test(target) ? target : `https://${target}`,
    );
  } catch {
    return { ok: false, error: "Invalid target URL" };
  }

  // Fetch target page → extract internal links → BFS-shallow (depth 1)
  const targetHtml = await fetchText(parsedTarget.toString());
  if (!targetHtml) {
    return { ok: false, error: "Couldn't fetch target URL" };
  }

  const baseOrigin = parsedTarget.origin;
  const seedLinks = extractInternalLinks(targetHtml, parsedTarget.toString());

  // Try the sitemap as a richer source
  const sitemapLinks = (await sitemapUrls(baseOrigin).catch(() => [])).filter((u) => {
    try {
      return bare(u).split("/")[0] === bare(baseOrigin);
    } catch {
      return false;
    }
  });

  // Pages the site itself links from here come first; the sitemap fills up
  // the rest. One entry per page, however its address is written.
  const seen = new Set([bare(parsedTarget.toString())]);
  const combined = [...seedLinks, ...sitemapLinks]
    .filter((u) => {
      if (/\.(?:jpe?g|png|gif|webp|svg|ico|pdf|zip|mp[34]|xml|css|js)$/i.test(u.split(/[?#]/)[0])) return false;
      const key = bare(u);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, input.limit ?? 25);

  // Crawl each, look for keyword match in body text
  const suggestions: LinkSuggestion[] = [];
  let read = 0;
  await Promise.all(
    combined.map(async (url) => {
      const html = await fetchText(url, 8_000);
      if (!html) return;
      read++;
      const title = extractTitle(html);
      const text = strip(html);
      const ctx = findPhraseContext(text, keyword);
      if (!ctx) return;
      const alreadyLinks = pageLinksTo(html, parsedTarget.toString(), url);
      suggestions.push({
        fromUrl: url,
        fromTitle: title || new URL(url).pathname,
        matchedPhrase: keyword,
        context: ctx,
        alreadyLinks,
      });
    }),
  );

  // Sort: pages that DON'T already link first, then by URL length (deeper pages later)
  suggestions.sort((a, b) => {
    if (a.alreadyLinks !== b.alreadyLinks) return a.alreadyLinks ? 1 : -1;
    return a.fromUrl.length - b.fromUrl.length;
  });

  const out = {
    ok: true as const,
    targetUrl: parsedTarget.toString(),
    targetKeyword: keyword,
    pagesScanned: read,
    suggestions,
  };
  await recordToolRun({
    toolId: "internal-linking",
    label: `${keyword} · ${suggestions.length} link ops · ${read} pages scanned`,
    clientId: input.clientId ?? null,
    input: {
      targetUrl: parsedTarget.toString(),
      keyword,
      clientId: input.clientId,
    },
    result: out,
    findings: linkFindings(
      parsedTarget.toString(),
      keyword,
      suggestions.filter((s) => !s.alreadyLinks).length,
    ),
  });
  return out;
}
