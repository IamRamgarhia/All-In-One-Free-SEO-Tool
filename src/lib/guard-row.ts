/**
 * `guardAction` for an action that is given a row's id, not a client's.
 *
 * An id says nothing about whose row it is, and neither does a client id
 * sent next to it: anyone signed in can post any pair of numbers. So the
 * owner is read from the row itself.
 */

import { eq, inArray } from "drizzle-orm";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";
import { db } from "@/db/client";
import {
  aiVisibilityChecks,
  auditIssues,
  audits,
  keywords,
  serpFeatureSnapshots,
} from "@/db/schema";
import { guardAction, type ActionNeed } from "./action-guard";

type OwnedTable = SQLiteTable & { id: SQLiteColumn; clientId: SQLiteColumn };

/** Tables whose client is the client of another row. */
const THROUGH = [
  { table: auditIssues, key: auditIssues.auditId, parent: audits },
  { table: aiVisibilityChecks, key: aiVisibilityChecks.keywordId, parent: keywords },
  { table: serpFeatureSnapshots, key: serpFeatureSnapshots.keywordId, parent: keywords },
] as const;

/**
 * Passes for an id that does not exist, so the action can answer that
 * itself, and for a row that belongs to no client.
 */
export async function guardRow(
  need: ActionNeed,
  table: OwnedTable | (typeof THROUGH)[number]["table"],
  ids: unknown,
): Promise<void> {
  await guardAction(need);
  const wanted = [ids].flat().map(Number).filter((id) => Number.isInteger(id) && id > 0);
  if (wanted.length === 0) return;

  const through = THROUGH.find((t) => t.table === table);
  const owners = through
    ? await db
        .selectDistinct({ clientId: through.parent.clientId })
        .from(through.table)
        .innerJoin(through.parent, eq(through.key, through.parent.id))
        .where(inArray(through.table.id, wanted))
    : await db
        .selectDistinct({ clientId: (table as OwnedTable).clientId })
        .from(table)
        .where(inArray(table.id, wanted));
  for (const { clientId } of owners) await guardAction(need, clientId);
}
