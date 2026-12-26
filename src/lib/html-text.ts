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
export function isArticle(url: string, html: string): boolean {
  if (metaContent(html, "og:type", "property")?.toLowerCase() === "article") return true;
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
