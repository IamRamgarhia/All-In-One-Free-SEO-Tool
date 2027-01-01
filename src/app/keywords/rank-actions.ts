"use server";

import { safeRevalidatePath } from "@/lib/safe-revalidate";
import { eq, inArray } from "drizzle-orm";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { dataDir } from "@/lib/data-dir";
import { db } from "@/db/client";
import {
  clients,
  keywordRankings,
  keywords,
  serpScreenshots,
} from "@/db/schema";
import { checkRank, shutdownBrowser } from "@/lib/rank-checker";
import { resumeBrowserRankChecks } from "@/lib/rank-backoff";
import { comparePositions } from "@/lib/rank-comparison";
import { prefetchGscSnapshot, resolveRank } from "@/lib/rank-resolve";
import type { GscRankLookup } from "@/lib/rank-gsc";
import { notify } from "@/lib/notifier";
import { guardAction } from "@/lib/action-guard";
import type { RankSource } from "@/lib/serp/sources";

function screenshotsRoot(): string {
  if (process.env.SEO_SCREENSHOTS_DIR) return process.env.SEO_SCREENSHOTS_DIR;
  // Co-located with the rest of the user's data (DB, encryption key) so
  // a Docker volume backup or a "copy the install folder" backup is
  // complete without needing a separate path.
  return path.join(dataDir(), "screenshots");
}

export type CheckRankResult =
  | {
      ok: true;
      keywordId: number;
      query: string;
      position: number | null;
      engine: "google" | "duckduckgo";
      previousPosition: number | null;
      /** Where the number came from. See src/lib/rank-resolve.ts. */
      source: RankSource;
      /** GSC only: the day it describes, which is not today. */
      dataDate: string | null;
      /** GSC only: impressions behind the average, i.e. how much to trust it. */
      impressions: number | null;
      /** Set when GSC was skipped, explaining why. Worth surfacing. */
      gscSkipReason?: string;
    }
  | { ok: false; error: string };

function rankCountry(row: {
  kwCountry: string | null;
  clientCountry: string | null;
}) {
  return (row.kwCountry || row.clientCountry || "US").trim().toUpperCase();
}

export async function checkRankAction(
  keywordId: number,
  device: "desktop" | "mobile" = "desktop",
  /**
   * A GSC snapshot the caller already fetched for this client and country. Passing it
   * turns a batch run from N API calls into one per country; omitting it makes this
   * fetch per-query, which is correct for a single manual re-check.
   */
  snapshot?: GscRankLookup | null,
  /** One of many, or nobody is watching: respect the pause after blocks. */
  automatic = false,
): Promise<CheckRankResult> {
  await guardAction("edit");
  if (!Number.isFinite(keywordId) || keywordId <= 0) {
    return { ok: false, error: "Invalid keyword id" };
  }

  const [row] = await db
    .select({
      id: keywords.id,
      query: keywords.query,
      clientId: keywords.clientId,
      clientName: clients.name,
      clientUrl: clients.url,
      kwCountry: keywords.country,
      kwCity: keywords.city,
      kwLanguage: keywords.language,
      clientCountry: clients.country,
      clientCity: clients.city,
      clientLanguage: clients.language,
      gscProperty: clients.gscProperty,
    })
    .from(keywords)
    .leftJoin(clients, eq(keywords.clientId, clients.id))
    .where(eq(keywords.id, keywordId))
    .limit(1);

  if (!row || !row.clientUrl) {
    return { ok: false, error: "Keyword or client not found" };
  }
  await guardAction("edit", row.clientId);
  if (!automatic) resumeBrowserRankChecks();

  // Locale precedence: keyword-specific > client-level > default US/en.
  const locale = {
    country: rankCountry(row),
    city: row.kwCity ?? row.clientCity ?? undefined,
    language: row.kwLanguage || row.clientLanguage || "en",
  };

  // Most recent prior reading (for delta + alerts).
  //
  // The source comes with it. Selecting the position alone is what let
  // this compare a Search Console average against a live scrape and
  // call the difference a ranking drop — see lib/rank-comparison.ts.
  const previous = await db
    .select({
      position: keywordRankings.position,
      source: keywordRankings.source,
    })
    .from(keywordRankings)
    .where(eq(keywordRankings.keywordId, keywordId))
    .orderBy(keywordRankings.checkedAt)
    .all();
  const previousReading =
    previous.length > 0 ? previous[previous.length - 1] : null;
  const previousPosition = previousReading?.position ?? null;

  // Capture screenshot on first check or when previous position is unknown.
  // Subsequent checks only screenshot if we know the position changed by ≥3
  // (we can't know the new position until we run the check, so we always
  // capture if the prior position was null or if there's no prior).
  const wantScreenshot = previousPosition === null;

  // GSC first. Google's own number for this query beats anything we can
  // parse out of a SERP page, costs no browser, and can't be captcha'd.
  // Falls back to scraping when the client hasn't connected Search
  // Console, or when the query got no impressions to read a position from.
  const result = await resolveRank({
    query: row.query,
    domain: row.clientUrl,
    device,
    gscProperty: row.gscProperty,
    clientIdScope: row.clientId,
    screenshot: wantScreenshot,
    snapshot,
    ...locale,
  });

  // A check that could not read a results page has no position to
  // record. Storing its null wrote "fell out of the top 100" into the
  // history — and into every chart and report built from it — for what
  // was really a blocked request.
  if (result.error && result.position === null) {
    return { ok: false, error: result.error };
  }

  await db.insert(keywordRankings).values({
    keywordId,
    position: result.position,
    url: result.url,
    checkedAt: result.checkedAt,
    device,
    source: result.source,
    impressions: result.impressions,
    dataDate: result.dataDate,
  });

  const movement = comparePositions(previousReading, {
    position: result.position,
    source: result.source,
  });

  // Persist screenshot if we got one (or if position changed meaningfully).
  // A cross-source comparison is not a change, so it does not earn the
  // extra browser launch either.
  const positionChangedBigly =
    movement.drop !== null && Math.abs(movement.drop) >= 3;

  let buffer = result.screenshotBuffer;
  if (!buffer && positionChangedBigly && result.source === "scrape") {
    // Re-run with screenshot just to capture this state — rare path.
    //
    // Only for scraped results: there is no SERP to photograph when the
    // number came from Search Console, and launching a browser to
    // screenshot a page that had nothing to do with the reading would
    // produce evidence of the wrong thing.
    const r2 = await checkRank(row.query, row.clientUrl, {
      screenshot: true,
      device,
      ...locale,
    }).catch(() => null);
    buffer = r2?.screenshotBuffer;
  }

  if (buffer) {
    try {
      const root = screenshotsRoot();
      const dir = path.join(root, String(keywordId));
      await mkdir(dir, { recursive: true });
      const filename = `${result.checkedAt.getTime()}.jpg`;
      const filePath = path.join(dir, filename);
      await writeFile(filePath, buffer);
      await db.insert(serpScreenshots).values({
        keywordId,
        position: result.position,
        filePath,
        capturedAt: result.checkedAt,
      });
    } catch {
      // Don't fail the rank check if screenshot save fails
    }
  }

  // Score-drop-style alert: if we previously ranked and dropped 5+
  // positions *in the same measurement*. movement.drop is null when the
  // two readings came from different sources, which is not a drop — it
  // is two different questions with two different answers.
  if (movement.drop !== null && movement.drop >= 5) {
    notify({
      title: `Ranking drop — ${row.clientName ?? "Client"}`,
      body: `"${row.query}" fell from #${previousPosition} to #${result.position}.`,
      level: "warning",
      fields: [
        { label: "Keyword", value: row.query },
        {
          // Both readings, not just the latest. The old field named only
          // the current source, which read as though the comparison had
          // provenance when it could not have had.
          label: "Source",
          value:
            result.source === "gsc"
              ? `Search Console (${result.dataDate}), both readings`
              : "Live SERP check, both readings",
        },
        {
          label: "Change",
          value: `▼ ${movement.drop} positions`,
        },
      ],
    }).catch(() => {});
  }

  safeRevalidatePath("/keywords");

  return {
    ok: true,
    keywordId,
    query: row.query,
    position: result.position,
    // Kept for the existing UI. GSC results have no engine in the
    // scraping sense — they are Google by definition.
    engine: "google" as const,
    previousPosition,
    source: result.source,
    dataDate: result.dataDate,
    impressions: result.impressions,
    gscSkipReason: result.gscSkipReason,
  };
}

export type BatchRankSummary = {
  total: number;
  fromGsc: number;
  fromScrape: number;
  failed: number;
  /** Why the first failed check failed, so the button can say. */
  error?: string;
};

/**
 * Check every keyword tracked for one client.
 *
 * Scoped because the button sits on a client's page. It used to check
 * every client's keywords from there.
 *
 * Share one Search Console snapshot per country. The same query can have
 * different positions in different countries.
 */
export async function checkAllRanksAction(
  clientId: number,
): Promise<BatchRankSummary> {
  await guardAction("edit", clientId);
  const all = await db
    .select({
      id: keywords.id,
      clientUrl: clients.url,
      gscProperty: clients.gscProperty,
      kwCountry: keywords.country,
      clientCountry: clients.country,
    })
    .from(keywords)
    .leftJoin(clients, eq(keywords.clientId, clients.id))
    .where(eq(keywords.clientId, clientId));

  const valid = all.filter((k) => k.clientUrl && Number.isFinite(k.id));
  const summary: BatchRankSummary = {
    total: valid.length,
    fromGsc: 0,
    fromScrape: 0,
    failed: 0,
  };
  if (valid.length === 0) return summary;
  resumeBrowserRankChecks();

  const snapshots = new Map<string, GscRankLookup | null>();

  // Still sequential, because the fallback path launches a browser and
  // parallel Chrome navigations are what turns a 1GB VPS into a swap
  // storm. Keywords answered by the snapshot cost nothing, so in the
  // common case this loop is now fast anyway.
  for (const k of valid) {
    const country = rankCountry(k);
    if (!snapshots.has(country)) {
      snapshots.set(
        country,
        await prefetchGscSnapshot({
          gscProperty: k.gscProperty,
          clientIdScope: clientId,
          country,
        }),
      );
    }
    const r = await checkRankAction(k.id, "desktop", snapshots.get(country), true);
    if (!r.ok) {
      summary.failed++;
      summary.error ??= r.error;
    }
    else if (r.source === "gsc") summary.fromGsc++;
    else summary.fromScrape++;
  }

  // Free up Chromium memory once the batch is done. No-op if every
  // keyword came from GSC and no browser was ever launched.
  await shutdownBrowser().catch(() => {});

  safeRevalidatePath("/keywords");
  return summary;
}

export async function clearRankHistoryAction(keywordIds: number[]) {
  await guardAction("edit");
  if (keywordIds.length === 0) return;
  const owners = await db
    .selectDistinct({ clientId: keywords.clientId })
    .from(keywords)
    .where(inArray(keywords.id, keywordIds));
  for (const { clientId } of owners) await guardAction("edit", clientId);
  await db
    .delete(keywordRankings)
    .where(inArray(keywordRankings.keywordId, keywordIds));
  safeRevalidatePath("/keywords");
}
