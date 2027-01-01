/**
 * Import a client's backlinks from Bing Webmaster Tools.
 *
 * Backlinks are this project's weakest data and the README says so
 * rather than implying parity with Ahrefs. Bing fixes that for one
 * specific, common case: a site the user has verified in Bing Webmaster
 * Tools. Microsoft hands over their own link graph for it, free.
 *
 * The honest limits, which the UI states rather than burying:
 *
 *   - Only sites the user has VERIFIED. This does nothing for
 *     competitors, which is half of what people want backlink data for.
 *   - Bing's index, not Google's. They overlap heavily but not
 *     completely, and a link Bing hasn't found isn't necessarily absent.
 *   - No authority metric. Bing doesn't publish one, and inventing a
 *     number here would be worse than leaving the column empty.
 *
 * A partial, honest picture beats no picture — but only if the user
 * knows which one they're looking at.
 */

import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { backlinks, clients } from "@/db/schema";
import {
  getBingApiKey,
  getBingInboundLinks,
  getBingLinkCounts,
  listBingSites,
} from "./bing-webmaster";
import { logActivity } from "./activity";
import { planSync, saveSyncPlan } from "./backlink-sync";

export type BingImportResult = {
  ok: boolean;
  added: number;
  updated: number;
  scannedPages: number;
  error?: string;
  /** Shown verbatim to the user when we couldn't do the whole job. */
  note?: string;
};

/**
 * How many of the client's own pages to fetch link details for.
 *
 * Each one is a separate API call, and a large site has thousands. The
 * link counts come back sorted, so the most-linked pages — the ones that
 * matter — are covered first. Bounded rather than exhaustive on purpose:
 * an import that hammers an API for ten minutes is one users cancel.
 */
const MAX_TARGET_PAGES = 50;
/** Pagination depth per target page. */
const MAX_LINK_PAGES = 5;

function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return "";
  }
}

/**
 * Match the client's site against the properties verified in Bing.
 *
 * Bing wants the siteUrl exactly as verified — "https://example.com/"
 * will not match a property registered as "http://www.example.com". So
 * compare on domain and hand back Bing's own string.
 */
export async function resolveBingSite(
  clientUrl: string,
): Promise<{ siteUrl: string } | { error: string }> {
  const target = domainOf(clientUrl);
  if (!target) return { error: "That client's URL doesn't parse." };

  let sites;
  try {
    sites = await listBingSites();
  } catch (err) {
    return {
      error: `Couldn't reach Bing Webmaster Tools: ${(err as Error).message}`,
    };
  }

  // Bing can hold http and https, or www and not, as separate sites.
  const own = sites.filter((s) => domainOf(s.Url) === target);
  const match = own.find((s) => s.IsVerified) ?? own[0];
  if (!match) {
    return {
      error:
        sites.length === 0
          ? "No sites found on that Bing account. Add and verify the site at bing.com/webmasters first."
          : `This client's domain isn't verified in Bing Webmaster Tools. Verified there: ${sites
              .map((s) => domainOf(s.Url))
              .filter(Boolean)
              .join(", ")}.`,
    };
  }
  if (!match.IsVerified) {
    return {
      error:
        "That site is in Bing Webmaster Tools but hasn't been verified yet. Bing only shares link data for verified sites.",
    };
  }

  return { siteUrl: match.Url };
}

export async function importBingBacklinks(
  clientId: number,
): Promise<BingImportResult> {
  const empty = { added: 0, updated: 0, scannedPages: 0 };

  if (!(await getBingApiKey())) {
    return {
      ok: false,
      ...empty,
      error:
        "No Bing Webmaster Tools API key. Get one free at bing.com/webmasters → Settings → API access, then add it in Settings.",
    };
  }

  const [client] = await db
    .select({ id: clients.id, url: clients.url, name: clients.name })
    .from(clients)
    .where(eq(clients.id, clientId))
    .limit(1);
  if (!client) return { ok: false, ...empty, error: "No such client." };

  const resolved = await resolveBingSite(client.url);
  if ("error" in resolved) {
    return { ok: false, ...empty, error: resolved.error };
  }

  let counts;
  try {
    counts = await getBingLinkCounts({ siteUrl: resolved.siteUrl });
  } catch (err) {
    return {
      ok: false,
      ...empty,
      error: `Bing rejected the link-counts request: ${(err as Error).message}`,
    };
  }

  if (counts.length === 0) {
    return {
      ok: true,
      ...empty,
      note: "Bing doesn't know of any inbound links to this site yet. That's normal for a new site, and it doesn't mean there are none — Bing's index isn't Google's.",
    };
  }

  // Most-linked pages first: bounded work, spent where it counts.
  const targets = counts
    .sort((a, b) => b.count - a.count)
    .slice(0, MAX_TARGET_PAGES);

  const clientDomain = domainOf(client.url);
  const found: Parameters<typeof planSync>[0]["links"][number][] = [];
  let unread = 0;
  let lastError = "";
  let more = counts.length > targets.length;

  for (const target of targets) {
    try {
      for (let page = 0, pages = 1; page < pages; page++) {
        const { links, totalPages } = await getBingInboundLinks({
          siteUrl: resolved.siteUrl,
          targetUrl: target.url,
          page,
        });
        if (links.length === 0) break;
        // Bing not saying how many there are means asking until one is empty.
        pages = Math.min(totalPages ?? MAX_LINK_PAGES, MAX_LINK_PAGES);
        if ((totalPages ?? 0) > MAX_LINK_PAGES) more = true;

        for (const l of links) {
          const domain = domainOf(l.sourceUrl);
          if (!domain) continue;
          // Self-links are not backlinks. Bing includes internal links in
          // this endpoint, and importing them would inflate the count with
          // the client's own pages — a number that looks like progress and
          // isn't.
          if (domain === clientDomain || domain.endsWith(`.${clientDomain}`)) continue;
          found.push({
            url: l.sourceUrl,
            domain,
            anchorText: l.anchorText,
            rel: null,
            targetUrl: target.url,
          });
        }
      }
    } catch (err) {
      // One page failing shouldn't discard everything already
      // collected — move on to the next target.
      unread++;
      lastError = (err as Error).message;
    }
  }

  const scannedPages = targets.length - unread;
  if (scannedPages === 0 && found.length === 0) {
    return {
      ok: false,
      ...empty,
      error: `Bing rejected every request for links: ${lastError}`,
    };
  }

  const notes: string[] = [];
  if (unread > 0) {
    notes.push(
      `${unread} page${unread === 1 ? "" : "s"} could not be read in full: ${lastError}`,
    );
  }
  if (found.length === 0 && unread === 0) {
    notes.push(
      "Bing reported inbound link counts but returned no links from other sites. If you expected some, the data may still be being compiled on their side — try again in a few days.",
    );
  } else if (more) {
    notes.push(
      `An import reads up to ${MAX_TARGET_PAGES} pages of the site and ${MAX_LINK_PAGES} lists of links for each, so there may be more links.`,
    );
  }
  const note = notes.join(" ") || undefined;
  if (found.length === 0) return { ok: true, ...empty, scannedPages, note };

  // Existing rows, so a re-import refreshes rather than duplicating, and a
  // link somebody disavowed stays disavowed.
  const existing = await db
    .select({
      id: backlinks.id,
      sourceUrl: backlinks.sourceUrl,
      status: backlinks.status,
    })
    .from(backlinks)
    .where(eq(backlinks.clientId, clientId));
  const now = new Date();
  // No authority score: Bing doesn't publish one, and inventing a number
  // would be worse than an empty column.
  const plan = planSync({
    clientId,
    target: client.url,
    links: found,
    existing,
    now,
    source: "bing_wmt",
  });
  await saveSyncPlan(plan, now);
  const added = plan.toInsert.length;

  await logActivity({
    kind: "client.created",
    message: `Imported ${added} new backlink${added === 1 ? "" : "s"} for ${client.name} from Bing Webmaster Tools.`,
    clientId,
    level: "success",
    dedupe: false,
  });

  return {
    ok: true,
    added,
    updated: plan.refreshIds.length + plan.recoverIds.length,
    scannedPages,
    note,
  };
}
