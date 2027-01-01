import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { workspaceSettings } from "@/db/schema";

const key = "automation.rank_sweep.browser_backoff";
const limit = 3;
const cooldown = 2 * 60 * 60 * 1000;
type State = { failures: number; retryAt: number };

function state(): State {
  const row = db.select().from(workspaceSettings).where(eq(workspaceSettings.key, key)).get();
  return (row?.value as State | undefined) ?? { failures: 0, retryAt: 0 };
}

function save(value: State) {
  const updatedAt = new Date();
  db.insert(workspaceSettings).values({ key, value, updatedAt })
    .onConflictDoUpdate({ target: workspaceSettings.key, set: { value, updatedAt } }).run();
}

export function browserRetryAt(): number | null {
  const { retryAt } = state();
  return retryAt > Date.now() ? retryAt : null;
}

/**
 * Somebody pressed a button: try again now. They may just have connected
 * their own browser, or changed network, and the pause is there to stop
 * the daily run hammering a block, not to refuse a person. Repeated
 * failures start it again.
 */
export function resumeBrowserRankChecks() {
  db.delete(workspaceSettings).where(eq(workspaceSettings.key, key)).run();
}

/** Only a readable search page (including a genuine absence) clears the streak. */
export async function withRankBackoff<T extends { error?: string; position: number | null }>(
  check: () => Promise<T>,
): Promise<T | number> {
  // Reserve the probe across workers, without holding a lock during the request.
  const retryAt = db.transaction(() => {
    const current = state();
    if (current.retryAt > Date.now()) return current.retryAt;
    if (current.failures >= limit) save({ failures: limit, retryAt: Date.now() + cooldown });
    return null;
  }, { behavior: "immediate" });
  if (retryAt) return retryAt;

  let readable = false;
  try {
    const result = await check();
    readable = !result.error || result.position !== null;
    return result;
  } finally {
    db.transaction(() => {
      const current = state();
      if (readable) {
        if (current.failures) db.delete(workspaceSettings).where(eq(workspaceSettings.key, key)).run();
      } else {
        const failures = Math.min(limit, current.failures + 1);
        save({ failures, retryAt: failures === limit ? Date.now() + cooldown : 0 });
      }
    }, { behavior: "immediate" });
  }
}
