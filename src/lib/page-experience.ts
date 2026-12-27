/**
 * What a page is like to arrive on, read from its HTML.
 *
 * Kept apart from the tool so it can be tested on pages in other
 * languages and from other builders. The first version looked for
 * English words everywhere, so every Japanese or Arabic page was a
 * "dead end" with "no clear action button", and it took the menu for the
 * opening paragraph, so nearly every page "didn't open with an answer".
 */
import { attr, decodeEntities, displayLength } from "./html-text";

/** Code and comments out: words inside a script are not on the page. */
const visibleMarkup = (html: string) =>
  html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|template|noscript)\b[\s\S]*?<\/\1\s*>/gi, " ");

const textOf = (html: string) =>
  decodeEntities(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

/** From `lang`, or from the words when the page does not say. */
export function isEnglishPage(html: string): boolean {
  const lang = attr(html.match(/<html\b[^>]*>/i)?.[0] ?? "<html>", "lang");
  if (lang) return /^en\b/i.test(lang.trim());
  const words = textOf(visibleMarkup(html)).toLowerCase().split(/\s+/).slice(0, 800);
  const common = words.filter((w) => /^(?:the|and|of|to|for|with|your|is|in|our)$/.test(w)).length;
  return words.length > 0 && common / words.length > 0.05;
}

const ACTION_WORDS =
  /\b(?:buy|sign\s*up|get started|download|book|contact|call|try|start|learn more|read more|explore|browse|shop|order|create|generate|subscribe|join|donate|apply|request|get a)\b/i;

/**
 * Links and buttons that offer a next step. In English by their words; in
 * any language by being a button, or a link styled or used as one.
 */
export function countActionLinks(html: string): number {
  const english = isEnglishPage(html);
  return [...visibleMarkup(html).matchAll(/<(a|button)\b((?:"[^"]*"|'[^']*'|[^'">])*)>([\s\S]*?)<\/\1>/gi)].filter(
    (m) => {
      const tag = `<${m[1]}${m[2]}>`;
      const text = textOf(m[3]);
      if (!text || text.length > 80) return false;
      if (english && ACTION_WORDS.test(text)) return true;
      if (/^(?:tel:|mailto:|https:\/\/wa\.me\/)/i.test(attr(tag, "href") ?? "")) return true;
      return m[1].toLowerCase() === "a"
        ? /(?:^|[\s_-])(?:btn|button|cta)(?:$|[\s_-])/i.test(attr(tag, "class") ?? "") ||
            attr(tag, "role") === "button"
        : attr(tag, "type") === "submit";
    },
  ).length;
}

/** The text a reader meets under the main heading, up to the next heading. */
export function openingText(html: string): string {
  const body = visibleMarkup(html.match(/<body\b[^>]*>([\s\S]*)/i)?.[1] ?? html);
  const after = body.match(/<\/h1\s*>([\s\S]*)/i)?.[1];
  if (after === undefined) return "";
  // The next heading may be a small one straight after the first, with the
  // introduction under it, so skip sections that say nothing.
  for (const part of after.split(/<h[1-6]\b[^>]*>[\s\S]*?<\/h[1-6]\s*>/i).slice(0, 3)) {
    const text = textOf(part.replace(/<(nav|button|select|form)\b[\s\S]*?<\/\1\s*>/gi, " "));
    if (displayLength(text) >= 40) return text.slice(0, 1500);
  }
  return "";
}

/**
 * Does the page answer before it explains? Only asked where a reader came
 * with a question, and only in a language whose answers can be recognised.
 */
export function timeToAnswer(
  html: string,
  url: string,
  intent: string,
): { score: number | null; note: string } {
  if (intent !== "informational" || new URL(url).pathname === "/") {
    return {
      score: null,
      note: "Not scored: this matters on articles and guides, and this isn't one.",
    };
  }
  if (!isEnglishPage(html)) {
    return { score: null, note: "Not scored: this check can only read English." };
  }
  const opening = openingText(html);
  if (!opening) {
    return { score: null, note: "Not scored: couldn't find the text under the main heading." };
  }
  const direct = /^[^.!?]{3,200}\b(?:is|are|means|measures|refers to|you can|you need|costs?|takes?)\b/i.test(opening);
  const summary = /tl;?dr|in short|summary|key takeaway|at a glance|quick answer/i.test(opening);
  return {
    score: Math.min(100, 40 + (direct ? 30 : 0) + (summary ? 30 : 0)),
    note: `${direct ? "Opens with a direct statement." : "Doesn't open with a direct answer."} ${summary ? "Has a summary near the top." : "No summary near the top."}`,
  };
}

export function detectFriction(html: string): string[] {
  const items: string[] = [];
  const markup = visibleMarkup(html);
  // Matched on the element, not the words: a privacy link in the footer
  // mentions cookies too.
  if (
    /<(?:div|section|aside|dialog|form)\b[^>]*(?:id|class|aria-label)=["'][^"']*(?:cookie|consent|gdpr)/i.test(markup)
  ) {
    items.push("Cookie banner in the page — check it doesn't cover the first screen");
  }
  if (/<(?:div|dialog|section)\b[^>]*class=["'][^"']*(?:popup|pop-up|modal|lightbox)/i.test(markup)) {
    items.push("Pop-up markup present — check it doesn't open as the page loads");
  }
  const adSlots = (html.match(/<ins\b[^>]*adsbygoogle|data-ad-slot/g) ?? []).length;
  if (adSlots >= 4) items.push(`${adSlots} ad slots — check they don't push the content down`);
  if (
    (markup.match(/<video\b[^>]*>/gi) ?? []).some((v) => /\bautoplay\b/i.test(v) && !/\bmuted\b/i.test(v))
  ) {
    items.push("A video plays with sound as the page opens");
  }
  return items;
}

export type PageIntent = "informational" | "commercial" | "transactional" | "navigational";

export function detectIntent(url: string, html: string): PageIntent {
  const path = new URL(url).pathname.toLowerCase();
  const has = (words: string) => new RegExp(`(?:^|[/_-])(?:${words})(?:$|[/_.-])`).test(path);
  if (has("buy|checkout|cart|basket|orders?|products?|shop|store")) return "transactional";
  if (has("pricing|prices|plans|compare|comparison|vs|alternatives?")) return "commercial";
  if (has("log-?in|sign-?in|contact|contact-us|about|about-us")) return "navigational";
  if (has("blog|guides?|learn|how-to|what-is|news|articles?|posts?|help|docs|wiki")) return "informational";
  // Then what the page offers, not what its scripts mention.
  const text = textOf(visibleMarkup(html));
  if (
    /add to (?:cart|bag|basket)|shop now|free (?:shipping|delivery) on|buy now|checkout|book now/i.test(text) ||
    /"@type"\s*:\s*"(?:Product|Offer)"|property=["']og:type["'][^>]*content=["']product/i.test(html)
  )
    return "transactional";
  if (/\b(?:pricing|our plans|free trial|start trial|get a quote|free quote|our services)\b/i.test(text))
    return "commercial";
  return "informational";
}
