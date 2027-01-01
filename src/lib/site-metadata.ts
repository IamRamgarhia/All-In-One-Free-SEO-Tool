import type { ClientSocialLinks } from "@/db/schema";
import { guardedFetch } from "./url-guard";
import { errorText } from "./network-error";
import { documentLanguage } from "./site-market";
import { decodeEntities, metaContent as readMeta, capHtml } from "./html-text";

export type SiteMetadata = {
  /** Final URL after redirects (origin-normalized). */
  url: string;
  documentLanguage?: string;
  /** Best-guess company / brand name (og:site_name > og:title > <title>). */
  name: string | null;
  description: string | null;
  /** Absolute URL to the most authoritative logo we could find. */
  logoUrl: string | null;
  /** From schema.org Organization / LocalBusiness JSON-LD if present. */
  address: string | null;
  phone: string | null;
  email: string | null;
  socialLinks: ClientSocialLinks;
  /** Heuristic Google Business Profile link if we found one in the page. */
  gbpUrl: string | null;
  /** Whether we managed to fetch the site at all. */
  reachable: boolean;
  /**
   * Why not, when `reachable` is false. Absent when it is true.
   *
   * This used to be a bare `catch {}`, so every caller could say only
   * "couldn't reach the site" — and the health report inherited that:
   * measured on 19 Nov 2026, nine nightly checks failed on one client
   * whose domain had stopped resolving, and not one stored error said
   * so. The fix is actionable in a minute ("that address does not
   * exist") and was invisible for 67 days.
   */
  unreachableReason?: string;
};

/** Site builders send 2 to 3 MB home pages; this is well past those. */
const MAX_PAGE_MB = 12;

const SOCIAL_PATTERNS: Array<{
  key: keyof ClientSocialLinks;
  host: RegExp;
}> = [
  { key: "facebook", host: /^(?:www\.|m\.)?facebook\.com$|^fb\.com$/i },
  { key: "twitter", host: /^(?:www\.)?(?:twitter|x)\.com$/i },
  { key: "instagram", host: /^(?:www\.)?instagram\.com$/i },
  { key: "linkedin", host: /^(?:www\.)?linkedin\.com$/i },
  { key: "youtube", host: /^(?:www\.|m\.)?youtube\.com$|^youtu\.be$/i },
  { key: "tiktok", host: /^(?:www\.)?tiktok\.com$/i },
  { key: "pinterest", host: /^(?:www\.)?pinterest\.[a-z.]+$/i },
  { key: "github", host: /^(?:www\.)?github\.com$/i },
];

/**
 * Fetch a URL and extract everything we need to seed a client record:
 * brand name, description, logo, NAP, social links, and GBP link.
 *
 * All extraction is best-effort. Any failure returns `reachable:false`
 * with sane defaults so callers can still create the client manually.
 */
export async function fetchSiteMetadata(rawUrl: string): Promise<SiteMetadata> {
  const url = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;

  const empty: SiteMetadata = {
    url,
    name: null,
    description: null,
    logoUrl: null,
    address: null,
    phone: null,
    email: null,
    socialLinks: {},
    gbpUrl: null,
    reachable: false,
  };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);

  let res: Response;
  try {
    res = await guardedFetch(url, {
      signal: controller.signal,
      headers: {
        "user-agent":
          "Mozilla/5.0 (compatible; SeoToolBot/0.1; +https://localhost)",
        accept: "text/html,application/xhtml+xml",
      },
    });
  } catch (err) {
    // errorText, not `.message`: a failed fetch's message is the bare
    // string "fetch failed" and the code naming the cause is on
    // `err.cause`.
    return { ...empty, unreachableReason: errorText(err) };
  } finally {
    clearTimeout(timeout);
  }

  // An HTTP error is NOT the same as unreachable, and saying which is
  // the difference between "check the address" and "the site is
  // blocking us". 403 from a WAF is the common one.
  if (!res.ok) {
    return {
      ...empty,
      unreachableReason: `the site answered HTTP ${res.status}`,
    };
  }

  // Guard against pathological responses (huge SPAs, accidental binary
  // downloads). Cap before reading the body fully.
  const cl = parseInt(res.headers.get("content-length") ?? "0", 10);
  if (cl > MAX_PAGE_MB * 1024 * 1024) {
    return {
      ...empty,
      unreachableReason: `the page is ${Math.round(cl / 1048576)} MB, larger than the ${MAX_PAGE_MB} MB this reads`,
    };
  }

  const finalUrl = res.url || url;
  const html = capHtml(await res.text());
  const headOnly = capHtml(html.split(/<body\b/i)[0], 120_000);

  const name = businessName(headOnly, finalUrl);
  const description = extractDescription(headOnly);
  const logoUrl = extractLogoUrl(headOnly, finalUrl);
  const { address, phone, email } = extractFromJsonLd(html);
  const phoneFromHtml = phone ?? extractPhone(html);
  const emailFromHtml = email ?? extractEmail(html);
  const { socialLinks, gbpUrl } = extractSocialAndGbp(
    html,
    `${name ?? ""} ${new URL(finalUrl).hostname}`,
  );

  return {
    url: finalUrl,
    documentLanguage: documentLanguage(headOnly),
    name,
    description,
    logoUrl,
    address,
    phone: phoneFromHtml,
    email: emailFromHtml,
    socialLinks,
    gbpUrl,
    reachable: true,
  };
}

function decode(s: string | undefined | null): string | null {
  if (!s) return null;
  return decodeEntities(s).replace(/\s+/g, " ").trim() || null;
}

function metaContent(html: string, attr: "name" | "property", value: string) {
  return decode(readMeta(html, value, attr));
}

/**
 * What the business is called.
 *
 * The first part of the title is a slogan as often as it is a name, and a
 * wrong name goes on every report: "AI Powered GST Accounting Software
 * for India", "Ghost - The Professional Publishing Platform", "All
 * products". The web address settles it, because the part of a title that
 * matches the domain is the name.
 */
export function businessName(html: string, url: string): string | null {
  const title = decode(html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1]);
  const site = metaContent(html, "property", "og:site_name");
  const said = [
    site,
    metaContent(html, "name", "application-name"),
    metaContent(html, "property", "og:title"),
    title,
  ].filter((s): s is string => !!s);
  const parts = said.flatMap((s) =>
    s.replace(/[®™©]/g, "").split(/\s*[|｜·•—–»]\s*|\s-\s|:\s/)
      .map((p) => p.trim().replace(/^welcome to (the )?/i, ""))
      .filter((p) => p && !/^(home|home ?page|front page|index|welcome|untitled|main)$/i.test(p)),
  );

  const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}\p{M}]/gu, "");
  const labels = hostLabels(url);
  const exact = parts.find((p) => labels.includes(squash(p)));
  if (exact) return exact;
  const near = parts
    .filter((p) => {
      const s = squash(p);
      return (
        p.split(/\s+/).length <= 6 &&
        labels.some((l) => s.startsWith(l) || (s.length >= 4 && l.startsWith(s)))
      );
    })
    // The same length: "Wix.com" before "wix.com".
    .sort((a, b) => a.length - b.length || Number(/^\p{Lu}/u.test(b)) - Number(/^\p{Lu}/u.test(a)))[0];
  if (near) return near;

  if (site && site.split(/\s+/).length <= 6) return site;
  // Nothing on the page looks like a name, so a short first part of the
  // title is the best there is, and then the address itself.
  if (parts[0] && parts[0].split(/\s+/).length <= 4) return parts[0];
  const label = labels[0];
  return label ? label[0].toUpperCase() + label.slice(1) : (parts[0] ?? null);
}

/** "shop.example.co.uk" → ["example"]. */
function hostLabels(url: string): string[] {
  try {
    const labels = new URL(url).hostname.replace(/^www\./, "").split(".");
    labels.pop();
    if (labels.length > 1 && /^(co|com|org|net|ac|gov|edu)$/.test(labels[labels.length - 1])) labels.pop();
    return labels
      .reverse()
      .map((l) => l.replace(/-/g, ""))
      .filter((l) => l.length >= 3);
  } catch {
    return [];
  }
}

function extractDescription(html: string): string | null {
  return (
    metaContent(html, "name", "description") ??
    metaContent(html, "property", "og:description") ??
    null
  );
}

function extractLogoUrl(html: string, baseUrl: string): string | null {
  // Prefer schema.org logo if surfaced as <link>, then og:image, then favicons.
  const candidates: Array<string | null | undefined> = [
    metaContent(html, "property", "og:image"),
    html.match(/<link[^>]+rel=["']apple-touch-icon["'][^>]+href=["']([^"']+)["']/i)?.[1],
    html.match(/<link[^>]+rel=["']icon["'][^>]+href=["']([^"']+)["']/i)?.[1],
    html.match(/<link[^>]+rel=["']shortcut icon["'][^>]+href=["']([^"']+)["']/i)?.[1],
  ];
  for (const c of candidates) {
    if (c) {
      try {
        return new URL(c, baseUrl).toString();
      } catch {
        continue;
      }
    }
  }
  // Fallback to /favicon.ico
  try {
    return new URL("/favicon.ico", baseUrl).toString();
  } catch {
    return null;
  }
}

function extractFromJsonLd(html: string): {
  address: string | null;
  phone: string | null;
  email: string | null;
} {
  const blocks = [
    ...html.matchAll(
      /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
    ),
  ];
  let address: string | null = null;
  let phone: string | null = null;
  let email: string | null = null;

  for (const m of blocks) {
    const body = m[1].trim();
    if (!body) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(body);
    } catch {
      continue;
    }
    const items = Array.isArray(parsed) ? parsed : [parsed];
    for (const item of items) {
      if (!item || typeof item !== "object") continue;
      const obj = item as Record<string, unknown>;
      const graph = Array.isArray(obj["@graph"])
        ? (obj["@graph"] as Record<string, unknown>[])
        : [obj];
      for (const node of graph) {
        const t = node["@type"];
        const types = Array.isArray(t) ? t.map(String) : [String(t ?? "")];
        const isOrg = types.some((x) =>
          /Organization|LocalBusiness|Restaurant|Store|Hotel|MedicalBusiness|ProfessionalService/i.test(
            x,
          ),
        );
        if (!isOrg) continue;
        if (!address) address = formatAddress(node["address"]);
        if (!phone) phone = stringOrNull(node["telephone"]);
        if (!email) {
          const emailRaw = stringOrNull(node["email"]);
          email = emailRaw ? emailRaw.replace(/^mailto:/i, "") : null;
        }
      }
    }
  }

  return { address, phone, email };
}

function stringOrNull(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

function formatAddress(v: unknown): string | null {
  if (!v) return null;
  if (typeof v === "string") return v.trim() || null;
  if (typeof v !== "object") return null;
  const a = v as Record<string, unknown>;
  const parts = [
    a.streetAddress,
    a.addressLocality,
    a.addressRegion,
    a.postalCode,
    a.addressCountry,
  ]
    .map((x) => (typeof x === "string" ? x.trim() : ""))
    .filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : null;
}

function extractPhone(html: string): string | null {
  const tel = html.match(/href=["']tel:([+\d()\-.\s]{6,})["']/i)?.[1];
  return tel ? decode(tel) : null;
}

function extractEmail(html: string): string | null {
  const mail = html.match(/href=["']mailto:([^"'?]+)["']/i)?.[1];
  return mail ? decode(mail) : null;
}

/** "jane-doe-4a1b" and "Jane Doe janedoe.com" are the same person. */
function sameName(slug: string, owner: string): boolean {
  const flat = owner.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const parts = slug.toLowerCase().split(/[^\p{L}]+/u).filter((w) => w.length >= 3);
  return parts.length > 0 && parts.slice(0, 2).every((w) => flat.includes(w));
}

/**
 * `owner` is the site's name and address. A linkedin.com/in/ page is one
 * person: it is the site's own only when it carries the site's name, and
 * otherwise an author or a member of staff.
 */
export function extractSocialAndGbp(html: string, owner: string): {
  socialLinks: ClientSocialLinks;
  gbpUrl: string | null;
} {
  const socialLinks: ClientSocialLinks = {};
  let gbpUrl: string | null = null;

  const hrefs = [
    ...html.matchAll(/href=["']([^"']+)["']/gi),
  ].map((m) => m[1]);

  for (const raw of hrefs) {
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      continue;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") continue;
    const host = parsed.hostname.toLowerCase();
    const href = parsed.toString();

    // Google Business Profile / Maps detection
    if (
      !gbpUrl &&
      (/(?:^|\.)google\.com$/i.test(host) || /goo\.gl$|maps\.app\.goo\.gl$/i.test(host)) &&
      /\/maps|\/place|share\.google/i.test(parsed.pathname + parsed.search)
    ) {
      gbpUrl = href;
    }

    for (const { key, host: pattern } of SOCIAL_PATTERNS) {
      if (pattern.test(host)) {
        // Skip share/intent URLs (e.g. facebook.com/sharer)
        if (
          /\/(sharer|share|intent|tr\?)/i.test(parsed.pathname + parsed.search)
        )
          continue;
        const person = parsed.pathname.match(/^\/in\/([^/]+)/i)?.[1];
        if (key === "linkedin" && person && !sameName(person, owner)) continue;
        // facebook.com on its own is a logo link, not a profile.
        if (parsed.pathname.length <= 1) continue;
        if (!socialLinks[key]) socialLinks[key] = href;
        break;
      }
    }
  }

  return { socialLinks, gbpUrl };
}
