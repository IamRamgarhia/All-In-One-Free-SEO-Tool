/**
 * Soft-404 catcher. Crawls the site, fetches each HTML page, flags pages
 * that return 200 but smell like 404s:
 *   - Visible text < 100 words
 *   - Body contains "page not found" / "404" / "doesn't exist" patterns
 *   - Title is generic 404 wording
 *   - Page is just nav + footer with no main content
 *
 * These are silent indexation killers. Google labels them in GSC as
 * "soft 404", but most teams never check.
 */

import { decodeEntities, isPrivatePage, wordCountOf } from "./html-text";
import { crawlSite } from "./sitemap-generator";

export type SoftFourOhFour = {
  url: string;
  status: number;
  /** Why we flagged it. */
  reason:
    | "thin-content"
    | "404-text-pattern"
    | "404-title-pattern"
    | "no-h1-thin";
  detail: string;
  wordCount: number;
};

export type Soft404Result = {
  ok: boolean;
  pagesChecked: number;
  flagged: SoftFourOhFour[];
  error?: string;
};

const TEXT_PATTERNS = [
  /\bpage not found\b/i,
  /\b404\s*-?\s*not found\b/i,
  /\bthis page (?:does(?:n['']?t)? exist|isn['']?t available)\b/i,
  /\bthe page you're looking for/i,
  /\bsorry,?\s*we couldn['']?t find/i,
  /\bnothing (?:matches|found here)\b/i,
  // The same sentence in other languages.
  /\bSeite (?:wurde )?nicht gefunden\b/i,
  /\bpage (?:introuvable|non trouvée)\b/i,
  /\bp[áa]gina no (?:encontrada|existe)\b/i,
  /\bp[áa]gina n[ãa]o (?:encontrada|existe)\b/i,
  /\bpagina non trovata\b/i,
  /\bpagina niet gevonden\b/i,
  /\b(?:sidan hittades inte|siden (?:blev|ble) ikke funnet|siden findes ikke)\b/i,
  /(?:nie znaleziono strony|strona nie istnieje|sayfa bulunamadı|страница не найдена)/i,
  /(?:ページが見つかりません|お探しのページは|页面不存在|找不到页面|找不到頁面|페이지를 찾을 수 없)/,
  /(?:الصفحة غير موجودة|पेज नहीं मिला|पृष्ठ नहीं मिला)/,
];

const TITLE_PATTERNS = [
  // Only as the whole title or a part of it on its own: "Common Excel
  // errors", "Peugeot 404" and "Sorry, Baby" are all real pages.
  /(?:^|[|–—:·-]\s*)(?:error\s*)?404(?:\s*(?:error|[|–—:·-]|$)|\s*not found)/i,
  /\b(?:page|file|url|content) not found\b/i,
  /^(?:not found|oops!?|error|server error)(?:\s*[|–—:·-]|$)/i,
];

const THIN_WORD_THRESHOLD = 100;

export async function findSoft404s(opts: {
  startUrl: string;
  maxPages?: number;
}): Promise<Soft404Result> {
  const maxPages = Math.min(opts.maxPages ?? 100, 300);

  try {
    new URL(opts.startUrl);
  } catch {
    return empty("Invalid start URL");
  }

  const flagged: SoftFourOhFour[] = [];
  let pagesChecked = 0;
  await crawlSite({
    startUrl: opts.startUrl,
    maxPages,
    maxDepth: 4,
    respectRobots: true,
    onPage: (page, html) => {
      pagesChecked++;
      // Google is already told to leave these out.
      const r = page.noindex ? null : checkSoft404(page.url, page.status, html);
      if (r) flagged.push(r);
    },
  });

  if (pagesChecked === 0) {
    return empty("Couldn't read any page. Check the address, or the site may be refusing automated visits.");
  }

  flagged.sort((a, b) => a.wordCount - b.wordCount);

  return {
    ok: true,
    pagesChecked,
    flagged,
  };
}

export function checkSoft404(url: string, status: number, html: string): SoftFourOhFour | null {
  // Check title for 404-like wording
  const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  const title = titleMatch ? decodeEntities(titleMatch[1]).trim() : "";
  for (const re of [...TITLE_PATTERNS, ...TEXT_PATTERNS]) {
    if (re.test(title)) {
      const text = extractMainText(html);
      return {
        url,
        status,
        reason: "404-title-pattern",
        detail: `Title "${title.slice(0, 60)}" matches a 404 pattern but page returns 200.`,
        wordCount: countWords(text),
      };
    }
  }

  // Extract main text (strip nav / footer / aside / script / style)
  const text = extractMainText(html);
  const wordCount = countWords(text);

  // 404-like body text patterns
  // On a short page only: a guide to fixing "page not found" says it too.
  for (const re of wordCount < 300 ? TEXT_PATTERNS : []) {
    if (re.test(text)) {
      return {
        url,
        status,
        reason: "404-text-pattern",
        detail: `Body contains 404-like text but page returns 200.`,
        wordCount,
      };
    }
  }

  // Thin content
  // A site map page is a list of links, usually inside the <nav> that
  // extractMainText drops.
  const isSiteMap = /\/(?:html-)?site-?map\/?$/i.test(new URL(url).pathname);
  // Search, booking and sign-in pages are a form and little else, and a
  // page whose text arrives by script has not been read at all.
  const isForm = isPrivatePage(url) || /<(?:form|input|select|textarea)\b/i.test(mainMarkup(html));
  const builtByScript =
    wordCount < 20 && /<div[^>]+id=["'](?:root|app|__next|__nuxt|___gatsby)["']|<app-root\b/i.test(html);
  if (wordCount < THIN_WORD_THRESHOLD && !isSiteMap && !isForm && !builtByScript) {
    const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    const hasH1 = !!h1Match && stripTags(h1Match[1]).trim().length > 0;
    if (!hasH1) {
      return {
        url,
        status,
        reason: "no-h1-thin",
        detail: `${wordCount} words, no H1. Likely a stub page.`,
        wordCount,
      };
    }
    return {
      url,
      status,
      reason: "thin-content",
      detail: `Only ${wordCount} words of visible content.`,
      wordCount,
    };
  }
  return null;
}

const mainMarkup = (html: string) =>
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<nav[\s\S]*?<\/nav>/gi, " ")
      .replace(/<footer[\s\S]*?<\/footer>/gi, " ")
      .replace(/<aside[\s\S]*?<\/aside>/gi, " ")
      .replace(/<header[\s\S]*?<\/header>/gi, " ");

function extractMainText(html: string): string {
  return stripTags(mainMarkup(html))
    .replace(/\s+/g, " ")
    .trim();
}

function countWords(text: string): number {
  return wordCountOf(text);
}

function stripTags(s: string): string {
  return s.replace(/<[^>]+>/g, " ");
}

function empty(error: string): Soft404Result {
  return { ok: false, pagesChecked: 0, flagged: [], error };
}
