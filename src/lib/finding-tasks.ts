import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { tasks } from "@/db/schema";
import { OPEN_TASK_STATUSES } from "./task-status";

type FindingTask = Omit<typeof tasks.$inferInsert, "clientId"> & { sourceRef: string };

/** Audit and agent tickets cover the same finding type, regardless of who ran first. */
export function insertFindingTasks(clientId: number, rows: FindingTask[], limit = rows.length) {
  if (limit <= 0) return 0;

  return db.transaction((tx) => {
    const open = tx
      .select({ ref: tasks.sourceRef })
      .from(tasks)
      .where(and(eq(tasks.clientId, clientId), inArray(tasks.status, OPEN_TASK_STATUSES)))
      .all();
    const seen = new Set(open.map(({ ref }) => ref?.replace(/^agent:/, "audit:")));
    const fresh: (typeof tasks.$inferInsert)[] = [];
    for (const row of rows) {
      const key = row.sourceRef.replace(/^agent:/, "audit:");
      if (seen.has(key)) continue;
      seen.add(key);
      fresh.push({ ...row, clientId });
      if (fresh.length === limit) break;
    }
    if (fresh.length) tx.insert(tasks).values(fresh).run();
    return fresh.length;
  }, { behavior: "immediate" });
}
