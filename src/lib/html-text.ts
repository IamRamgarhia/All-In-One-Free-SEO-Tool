/**
 * Reading values out of raw HTML, in one place.
 *
 * There were four copies of `decodeEntities`, each missing different
 * entities. React writes an apostrophe as `&#x27;`, which the crawler's
 * copy did not know, so a 157-character description was reported as 162
 * and "too long"; and an href kept as `?a=1&amp;b=2` is a different
 * address from the one the page links to, so crawls visited pages that do
 * not exist.
 *
 * Attribute values were read with `["']([^"']*)["']`, which ends at the
 * first quote of EITHER kind: `content="Don't miss it"` came back as "Don".
 */

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  ndash: "–", mdash: "—", hellip: "…", bull: "•", middot: "·",
  lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", laquo: "«", raquo: "»",
  copy: "©", reg: "®", trade: "™", euro: "€", pound: "£", times: "×",
};

/** One pass, so `&amp;lt;` becomes the text `&lt;` and not a tag. */
export function decodeEntities(s: string): string {
  return s.replace(
    /&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]+));/gi,
    (whole, dec?: string, hex?: string, name?: string) => {
      if (name) return NAMED[name] ?? NAMED[name.toLowerCase()] ?? whole;
      const code = dec ? Number(dec) : parseInt(hex ?? "", 16);
      if (!code || code > 0x10ffff) return whole;
      return code === 160 ? " " : String.fromCodePoint(code);
    },
  );
}

/** An attribute's decoded value. "" when present but empty, null when absent. */
export function attr(tag: string, name: string): string | null {
  // Walk every attribute in turn, so a word inside a quoted value
  // (title="no alt here") is never taken for an attribute.
  const body = tag.replace(/^<[^\s>/]+/, "");
  for (const m of body.matchAll(
    /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g,
  )) {
    if (m[1].toLowerCase() === name.toLowerCase()) {
      return decodeEntities(m[2] ?? m[3] ?? m[4] ?? "");
    }
  }
  return null;
}

/** `<meta name="description" content="…">`, whichever order they come in. */
export function metaContent(
  html: string,
  key: string,
  by: "name" | "property" | "http-equiv" = "name",
): string | null {
  for (const [tag] of html.matchAll(/<meta\b(?:"[^"]*"|'[^']*'|[^>"'])*>/gi)) {
    if (attr(tag, by)?.toLowerCase() !== key.toLowerCase()) continue;
    const content = attr(tag, "content");
    if (content !== null) return content.trim();
  }
  return null;
}

/**
 * Put quotes round attribute values that have none.
 *
 * `<html lang=en>` and `<link rel=canonical href=/x>` are valid HTML, and
 * minifiers (Hugo, Netlify, html-minifier) write them that way. Nearly
 * every check here looks for a quote, so those sites were told they had no
 * language, no canonical and no favicon when all three were present.
 *
 * Script and style bodies and comments are left exactly as they were.
 */
export function quoteAttributes(html: string): string {
  return html.replace(
    /<!--[\s\S]*?-->|(<(script|style)\b)((?:"[^"]*"|'[^']*'|[^'">])*)(>[\s\S]*?<\/\2\s*>)|(<[a-z][^\s>/]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/gi,
    (whole, rawOpen?: string, _n?: string, rawAttrs?: string, rest?: string, open?: string, attrs?: string) => {
      if (rawOpen) return rawOpen + quoteValues(rawAttrs ?? "") + rest;
      if (open) return open + quoteValues(attrs ?? "") + ">";
      return whole;
    },
  );
}

/**
 * `quoteAttributes`, plus every <meta> and <link> written one way: what it
 * is first, what it says last.
 *
 * HTML allows any order and platforms differ: Webflow writes
 * `<meta content="…" property="og:title">`. Some thirty patterns across the
 * tools look for the name first, so on those sites they reported no
 * description, no preview image and no canonical. Quotes inside a value are
 * written as entities, because the same patterns stop at an apostrophe.
 */
export function tidyHtml(html: string): string {
  return quoteAttributes(html).replace(
    /<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1\s*>|<(meta|link)\b((?:"[^"]*"|'[^']*'|[^'">])*)>/gi,
    (whole, _raw?: string, name?: string, attrs?: string) => {
      if (!name) return whole;
      const found = [
        ...(attrs ?? "").matchAll(/([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g),
      ].map((m) => ({ key: m[1], value: m[2] ?? m[3] }));
      if (found.length === 0) return whole;
      const place = (key: string) => {
        const i = ["rel", "name", "property", "http-equiv", "itemprop", "hreflang"].indexOf(key.toLowerCase());
        if (i >= 0) return i;
        return /^(content|href)$/i.test(key) ? 99 : 50;
      };
      found.sort((a, b) => place(a.key) - place(b.key));
      const body = found.map(({ key, value }) =>
        value === undefined
          ? key
          : `${key}="${value.replace(/"/g, "&quot;").replace(/'/g, "&#39;").replace(/>/g, "&gt;")}"`,
      );
      return `<${name} ${body.join(" ")}>`;
    },
  );
}

function quoteValues(attrs: string): string {
  if (!/=\s*[^\s"']/.test(attrs)) return attrs;
  return attrs.replace(
    /"[^"]*"|'[^']*'|=\s*([^\s"'>]+)/g,
    (whole, value?: string) => (value === undefined ? whole : `="${value}"`),
  );
}

/**
 * How many words a reader would count.
 *
 * Japanese, Chinese and Thai put no spaces between words, so splitting on
 * spaces called a full Japanese page "12 words, thin content".
 */
export function wordCountOf(text: string): number {
  const t = text.replace(/\s+/g, " ").trim();
  if (!t) return 0;
  const unspaced = t.match(UNSPACED)?.length ?? 0;
  if (unspaced === 0) return t.split(" ").length;
  // About two characters to a word in these scripts.
  const others = t.replace(UNSPACED, " ").trim();
  return Math.round(unspaced / 2) + (others ? others.split(/\s+/).length : 0);
}

const UNSPACED =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/gu;

/**
 * Length as a search result shows it. A Chinese, Japanese or Korean
 * character is as wide as two Latin ones, and results are cut by width.
 */
export function displayLength(text: string): number {
  const wide = text.match(
    /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu,
  );
  return [...text].length + (wide?.length ?? 0);
}

/**
 * Resources an https page asks for over plain http.
 *
 * Only things the browser loads. A link to an http page is not one, and
 * neither is `<link rel="profile" href="http://gmpg.org/xfn/11">`, which
 * most WordPress themes print: counting them reported a high-severity
 * fault on almost every WordPress site.
 */
export function insecureResources(html: string): string[] {
  const body = html.replace(/<!--[\s\S]*?-->/g, "").replace(
    /(<(script|style)\b(?:"[^"]*"|'[^']*'|[^'">])*>)[\s\S]*?<\/\2\s*>/gi,
    "$1",
  );
  const out: string[] = [];
  for (const [tag, name] of body.matchAll(
    /<(img|script|iframe|video|audio|source|embed|object|link|input|track)\b(?:"[^"]*"|'[^']*'|[^>"'])*>/gi,
  )) {
    const isLink = name.toLowerCase() === "link";
    if (isLink && !/\b(stylesheet|icon|preload|modulepreload|manifest)\b/i.test(attr(tag, "rel") ?? "")) continue;
    const url = attr(tag, isLink ? "href" : name.toLowerCase() === "object" ? "data" : "src");
    if (url && /^http:\/\/(?!localhost|127\.0\.0\.1)/i.test(url.trim())) out.push(url.trim());
  }
  return out;
}

/** Every <img> tag, with a `>` inside a quoted attribute left alone. */
export function imgTags(html: string): string[] {
  return html.match(/<img\b(?:"[^"]*"|'[^']*'|[^>"'])*>/gi) ?? [];
}

/**
 * Does this image reserve no space, so the page can jump when it loads?
 *
 * One positioned to fill its parent takes no space of its own, so it needs
 * no width or height. That is how next/image's `fill` renders.
 */
export function lacksDimensions(img: string): boolean {
  if (/^\s*\d/.test(attr(img, "width") ?? "") && /^\s*\d/.test(attr(img, "height") ?? "")) {
    return false;
  }
  const style = attr(img, "style") ?? "";
  return !(
    attr(img, "data-nimg") === "fill" ||
    /position\s*:\s*(absolute|fixed)|aspect-ratio\s*:/i.test(style)
  );
}

/**
 * The typed items in a parsed JSON-LD block. `@graph` holds several under
 * one `@context`, and is valid; it was being reported as "Missing @type".
 */
export function jsonLdItems(parsed: unknown): unknown[] {
  return (Array.isArray(parsed) ? parsed : [parsed]).flatMap((item) => {
    const o = item as Record<string, unknown> | null;
    if (!o || typeof o !== "object" || !Array.isArray(o["@graph"]) || o["@type"]) return [item];
    return o["@graph"].map((g) =>
      g && typeof g === "object" ? { "@context": o["@context"], ...g } : g,
    );
  });
}

/** Something with an author and a date: a post, a guide, a news story. */
export function isArticle(
  url: string,
  html: string,
  /**
   * Yoast writes og:type "article" on every WordPress page, the contact
   * page included, so it is a hint and not evidence.
   */
  trustOgType = true,
): boolean {
  if (trustOgType && metaContent(html, "og:type", "property")?.toLowerCase() === "article") return true;
  if (/"@type"\s*:\s*\[?\s*"(?:\w*Article|BlogPosting|HowTo)"/.test(html)) return true;
  return /\/(?:blog|news|articles?|posts?|guides?|learn)\/[^/]+/i.test(new URL(url).pathname);
}

/**
 * Sign-in, account and checkout pages. They belong out of search results,
 * so noindex on one is right and not a fault to report.
 */
export function isPrivatePage(url: string): boolean {
  return /\/(?:(?:sign|log)-?(?:in|out|up)|register|(?:my-)?account|cart|basket|checkout|(?:forgot|reset)-password|wp-login\.php|wp-admin|admin|dashboard)(?:\/|$)/i.test(
    new URL(url).pathname,
  );
}

/**
 * A page cut to a size that is safe to search, without losing the page.
 *
 * Site builders put megabytes of code before the content: Wix's own home
 * page has its first link after 2 MB. A plain cut at that point left
 * "no links, no images, no hreflang" for a page that has all three. Only
 * when a page is over the limit, the code goes first and the cut second.
 */
export function capHtml(html: string, max = 1_500_000): string {
  if (html.length <= max) return html;
  return html
    .replace(
      /(<(script|style)\b(?:"[^"]*"|'[^']*'|[^'">])*>)[\s\S]*?(<\/\2\s*>)/gi,
      (whole, open: string, _name: string, close: string) =>
        /ld\+json/i.test(open) ? whole : open + close,
    )
    .replace(/\bdata:[^"'\s)]{200,}/g, "data:,")
    .slice(0, max);
}

/**
 * Where an image comes from, including one a script loads later.
 *
 * Lazy-loading scripts put a blank placeholder in `src` and the picture
 * in `data-src` or a relative of it. Reading `src` alone skipped nine
 * images in ten on a newspaper home page.
 */
export function imageSource(tag: string): { src: string; lazy: boolean } | null {
  const src = attr(tag, "src")?.trim();
  if (src && !/^(?:data:|about:)/i.test(src)) return { src, lazy: false };
  for (const name of ["data-src", "data-lazy-src", "data-original", "data-lazy", "data-image"]) {
    const later = attr(tag, name)?.trim();
    if (later && !/^data:/i.test(later) && !/\s/.test(later)) return { src: later, lazy: true };
  }
  for (const name of ["data-srcset", "data-lazy-srcset", "srcset"]) {
    const first = attr(tag, name)?.trim().split(/\s+/)[0]?.replace(/,$/, "");
    if (first && !/^data:/i.test(first)) return { src: first, lazy: name !== "srcset" };
  }
  return null;
}

/** The page's main heading as a reader gets it: a logo counts by its alt text. */
export function headingText(html: string): string {
  let logo = "";
  for (const m of html.replace(/<!--[\s\S]*?-->/g, "").matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)) {
    const text = decodeEntities(m[1].replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " "))
      .replace(/\s+/g, " ")
      .trim();
    if (text) return text;
    logo ||= imgTags(m[1]).map((t) => attr(t, "alt")?.trim() ?? "").find(Boolean) ?? "";
  }
  return logo;
}

/** Every structured-data type the page declares, single or in a list. */
export function schemaTypesOf(html: string): string[] {
  const types = new Set<string>();
  for (const m of html.matchAll(/"@type"\s*:\s*(\[[^\]]*\]|"[^"]*")/g)) {
    for (const t of m[1].matchAll(/"([^"]+)"/g)) types.add(t[1].replace(/^https?:\/\/schema\.org\//i, ""));
  }
  return [...types];
}

/**
 * Does the page say which business it belongs to? Schema.org has over a
 * hundred kinds of organisation, and a plumber marked up as "Plumber" was
 * told to add Organization.
 */
export function namesABusiness(types: string[]): boolean {
  return types.some((t) =>
    /(?:Organization|Business|Corporation|Store|Shop|Restaurant|Cafe\w*|Bakery|Hotel|Resort|Plumber|Electrician|Locksmith|Contractor|Dentist|Physician|Clinic|Hospital|Pharmacy|Attorney|Notary|LegalService|FinancialService|Agency|Agent|Salon|Spa|School|College\w*|University|Library|Museum|Dealer|Repair|Rental|Airline|NGO|Brand|Gym|Team)$/.test(t),
  );
}
