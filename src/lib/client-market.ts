/**
 * Changing the country and language a client is tracked in.
 *
 * Every keyword stores its own market, copied from the client when it was
 * added. So correcting the client alone changed nothing: its keywords went
 * on being checked in the old country.
 */

import { and, count, eq, exists, inArray, not, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { clientMetricSnapshots, clients, keywordRankings, keywords } from "@/db/schema";
import { keywordMarket } from "./site-market";

type Market = { country: string | null; language: string | null };

/** The keywords still in the client's own market, not one picked for them. */
function following(clientId: number, market: Market) {
  return and(
    eq(keywords.clientId, clientId),
    eq(keywords.country, market.country ?? "US"),
    eq(sql`coalesce(${keywords.language}, 'en')`, market.language ?? "en"),
  );
}

const measured = exists(
  db
    .select({ one: sql`1` })
    .from(keywordRankings)
    .where(eq(keywordRankings.keywordId, keywords.id)),
);

/** How many of the keywords that would move already have readings. */
export async function measuredFollowers(client: Market & { id: number }): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(keywords)
    .where(and(following(client.id, client), measured));
  return row?.n ?? 0;
}

/**
 * Save the client's market and move the keywords that follow it.
 *
 * Keywords with readings move only when `moveMeasured` is set, and lose
 * those readings: a position in one country followed by a position in
 * another would be reported everywhere as a rise or a fall. The totals
 * already taken from them go too, for the same reason.
 */
export async function changeClientMarket(
  clientId: number,
  next: { country?: string | null; language?: string | null },
  moveMeasured = false,
): Promise<void> {
  const [old] = await db
    .select({ country: clients.country, language: clients.language })
    .from(clients)
    .where(eq(clients.id, clientId))
    .limit(1);
  if (!old) return;
  const market = keywordMarket(old, next);
  if (market.country === old.country && market.language === old.language) return;

  db.transaction((tx) => {
    const moving = tx
      .select({ id: keywords.id })
      .from(keywords)
      .where(and(following(clientId, old), moveMeasured ? undefined : not(measured)))
      .all()
      .map((k) => k.id);
    const { changes: deleted } = tx
      .delete(keywordRankings)
      .where(inArray(keywordRankings.keywordId, moving))
      .run();
    if (deleted > 0) {
      tx.update(clientMetricSnapshots)
        .set({ top10Count: null, avgRankX100: null })
        .where(eq(clientMetricSnapshots.clientId, clientId))
        .run();
    }
    tx.update(keywords)
      .set({ ...market, updatedAt: new Date() })
      .where(inArray(keywords.id, moving))
      .run();
    tx.update(clients)
      .set({ ...market, updatedAt: new Date() })
      .where(eq(clients.id, clientId))
      .run();
  });
}
