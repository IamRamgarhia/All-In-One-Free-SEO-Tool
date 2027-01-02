/**
 * Lost-backlink watchdog. Once a week, fetch every "active" backlink's
 * source URL and scan for the target domain in the HTML. If not found,
 * flag status="lost" and create a recovery task. No task for an
 * imported link we never saw: see `missedUnseen`.
 *
 * Caps: only checks links last verified > 14 days ago, max 100 per run.
 * Avoids hammering small sites — randomised order, and a gap between two
 * pages of one site.
 */

import { and, eq, gt, inArray, lte, not, or, isNull, ne, sql, type SQL } from "drizzle-orm";
import { db } from "@/db/client";
import { backlinks, clients, tasks } from "@/db/schema";
import { logActivity } from "./activity";
import { getSetting, setSetting } from "./settings-store";
import { capHtml } from "./html-text";
import { guardedFetch } from "./url-guard";

const RUN_INTERVAL_MS = 6 * 24 * 60 * 60 * 1000;
const RECHECK_AGE_MS = 14 * 24 * 60 * 60 * 1000;
const PER_RUN_CAP = 100;
/** The daily agent calls a step failed after five minutes. */
const RUN_BUDGET_MS = 4 * 60 * 1000;
/** Between two pages of one site. */
const SAME_SITE_GAP_MS = 1500;

/**
 * How many consecutive misses before a link is called lost.
 *
 * One is not enough. A source page that renders its links with
 * JavaScript, one behind a consent wall, and one temporarily serving a
 * bot-block page all return 200 with no link in the HTML — identical, to
 * this check, to a link somebody removed.
 *
 * Flagging on the first miss produced a lost link that was not lost, a
 * high-priority recovery task nobody needed, and a line in the client's
 * report saying work had been undone. Two misses across two runs costs
 * at most one extra cycle on a genuinely dead link and removes most of
 * that.
 */
export const MISSES_BEFORE_LOST = 2;

/**
 * Does this HTML link to the target domain?
 *
 * Deliberately conservative about what counts as absent: an empty body
 * is not a missing link, it is a page we failed to read, and the caller
 * treats the two differently.
 */
export function linkPresent(html: string, targetDomain: string): boolean {
  if (html.length === 0) return false;
  // The caller passes the domain without www., and a site can use either.
  const domain = targetDomain.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`href=["'](https?:)?//(www\\.)?${domain}`, "i").test(html);
}

/**
 * What to do about one checked link.
 *
 * Pure, so the three outcomes can be tested without the network. Each of
 * them is a number somebody reads: a false "lost" claims work was undone
 * that was not, and a missed one hides a link that is genuinely gone.
 */
export function decideLink(opts: {
  present: boolean;
  missStreak: number;
}): { action: "seen" | "strike" | "lost"; missStreak: number } {
  if (opts.present) return { action: "seen", missStreak: 0 };
  const next = (opts.missStreak ?? 0) + 1;
  return next >= MISSES_BEFORE_LOST
    ? { action: "lost", missStreak: next }
    : { action: "strike", missStreak: next };
}

/**
 * Missed by our check, and never seen by us before that: the link came with
 * an import from Bing or Ahrefs, and their lists can be old. So it is no news
 * that somebody removed a link. `lastSeen` moves past `firstSeen` the first
 * time we find the link, and a status set by hand clears the streak.
 */
export const missedUnseen = sql<number>`(${backlinks.source} in ('bing_wmt', 'ahrefs_wmt') and ${backlinks.lastSeen} <= ${backlinks.firstSeen} and ${backlinks.missStreak} > 0)`;

/** The lost links worth telling anybody about. */
export const reportablyLost = and(eq(backlinks.status, "lost"), not(missedUnseen))!;

const USER_AGENT =
  "Mozilla/5.0 (compatible; SeoToolBot/1.0; +https://example.com/bot)";

export async function runLostLinkCheck(): Promise<{
  checked: number;
  lost: number;
}> {
  const last = await getSetting<number>("lost_link_runner.last_run").catch(
    () => null,
  );
  if (typeof last === "number" && Date.now() - last < RUN_INTERVAL_MS) {
    return { checked: 0, lost: 0 };
  }
  await setSetting("lost_link_runner.last_run", Date.now());

  const cutoff = new Date(Date.now() - RECHECK_AGE_MS);
  const due = (misses: SQL) =>
    db
      .select({
        id: backlinks.id,
        clientId: backlinks.clientId,
        missStreak: backlinks.missStreak,
        sourceUrl: backlinks.sourceUrl,
        sourceDomain: backlinks.sourceDomain,
        targetUrl: backlinks.targetUrl,
        // Read before this check. Means something only for a link about to
        // be called lost, which has a miss already.
        unseen: missedUnseen,
        clientUrl: clients.url,
      })
      .from(backlinks)
      .leftJoin(clients, eq(backlinks.clientId, clients.id))
      .where(
        and(
          eq(backlinks.status, "active"),
          ne(backlinks.sourceUrl, ""),
          or(isNull(backlinks.lastSeen), lte(backlinks.lastSeen, cutoff))!,
          misses,
        ),
      )
      // Not oldest first: pages that always refuse us would fill every run.
      .orderBy(sql`random()`)
      .limit(PER_RUN_CAP);
  // A link missed once gets its second look first, or on a long list it
  // could take months. In turns with the others, for the same reason as
  // above: a run can end on its places or on its time.
  const missed = await due(gt(backlinks.missStreak, 0));
  const rest = await due(eq(backlinks.missStreak, 0));
  const candidates = Array.from({ length: PER_RUN_CAP }, (_, i) => [missed[i], rest[i]])
    .flat()
    .filter((b) => b !== undefined)
    .slice(0, PER_RUN_CAP);

  let checked = 0;
  let lost = 0;
  const lastAsked = new Map<string, number>();
  const stopAt = Date.now() + RUN_BUDGET_MS;

  for (const b of candidates) {
    // The rest stay due, so the next run can take them.
    if (Date.now() >= stopAt) break;
    const targetDomain = extractDomain(b.targetUrl ?? b.clientUrl ?? "");
    if (!targetDomain) continue;

    const wait = (lastAsked.get(b.sourceDomain) ?? 0) + SAME_SITE_GAP_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));

    let html = "";
    try {
      // Guarded: a source URL is whatever discovery found or a user
      // typed, and this now runs on a schedule rather than on a click.
      const res = await guardedFetch(b.sourceUrl, {
        headers: { "user-agent": USER_AGENT, accept: "text/html" },
        // Covers the body too: a page can start to answer and never end.
        signal: AbortSignal.timeout(12_000),
        redirect: "follow",
      });
      // Blocked or broken for now says nothing about the link. Gone does.
      if (!res.ok && res.status !== 404 && res.status !== 410) continue;
      if (res.ok) html = capHtml(await res.text());
    } catch {
      // network errors don't count as "lost" — give the link the benefit
      // of the doubt and skip until next run
      continue;
    } finally {
      lastAsked.set(b.sourceDomain, Date.now());
    }
    checked++;

    // One decision function, used here and tested directly. Writing the
    // rule twice is how the two drift.
    const verdict = decideLink({
      present: linkPresent(html, targetDomain),
      missStreak: b.missStreak ?? 0,
    });
    const streak = verdict.missStreak;
    // Since the run started, somebody may have set the status, or a search
    // may have found the link.
    const unchanged = and(
      eq(backlinks.id, b.id),
      eq(backlinks.status, "active"),
      eq(backlinks.missStreak, b.missStreak),
    );

    if (verdict.action === "seen") {
      await db
        .update(backlinks)
        .set({ lastSeen: new Date(), missStreak: 0 })
        .where(unchanged);
      continue;
    }

    if (verdict.action === "strike") {
      // Only the streak. NOT lastSeen — that means "when we last saw the
      // link", and the candidate query uses it to decide what is due for
      // a re-check. Touching it here pushed the link outside the
      // fourteen-day window, so the second strike could never land and
      // nothing was ever marked lost again.
      await db
        .update(backlinks)
        .set({ missStreak: streak })
        .where(unchanged);
      continue;
    }

    {
      const marked = await db
        .update(backlinks)
        .set({
          status: "lost",
          // Not lastSeen, as above: reports print it as the day we saw it.
          missStreak: streak,
          updatedAt: new Date(),
        })
        .where(unchanged)
        .returning({ id: backlinks.id });
      if (marked.length === 0) continue;
      lost++;

      if (b.clientId) {
        await logActivity({
          kind: "page.changed",
          message: b.unseen
            ? `Did not find the imported link from ${b.sourceDomain}`
            : `Lost backlink from ${b.sourceDomain}`,
          level: b.unseen ? "info" : "warning",
          clientId: b.clientId,
          entityType: "backlink",
          entityId: b.id,
        });
        if (b.unseen) continue;
        const sourceRef = `lost-${b.id}`;
        const [open] = await db
          .select({ id: tasks.id })
          .from(tasks)
          .where(
            and(
              eq(tasks.source, "lost_link"),
              eq(tasks.sourceRef, sourceRef),
              inArray(tasks.status, ["todo", "in_progress"]),
            ),
          )
          .limit(1);
        // Lost, found and lost again is still one thing to do.
        if (open) continue;
        await db.insert(tasks).values({
          clientId: b.clientId,
          title: `Recover lost link from ${b.sourceDomain}`,
          description: `Originally pointing to ${b.targetUrl ?? "(target URL unknown)"}.\nSource: ${b.sourceUrl}`,
          whyItMatters:
            "Lost links are the cheapest links to recover — the publisher already considered you worth linking to once.",
          priority: "high",
          status: "todo",
          dueDate: new Date(Date.now() + 86_400_000 * 3),
          source: "lost_link",
          sourceRef,
        });
      }
    }
  }

  return { checked, lost };
}

function extractDomain(url: string): string | null {
  if (!url) return null;
  try {
    return new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`)
      .hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}
