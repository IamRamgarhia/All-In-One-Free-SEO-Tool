"use server";

// Bulk approval calls approveAction in a loop, and a loop can run
// outside a request — from the scheduler, or a script. revalidatePath
// throws there rather than no-opping, which turned a working bulk apply
// into a crash after the first item had already been written to the
// live site.
import { safeRevalidatePath } from "@/lib/safe-revalidate";
import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { db } from "@/db/client";
import { agentActions, clients } from "@/db/schema";
import {
  canManageSettings,
  canSeeClient,
  currentUser,
  visibleClientIds,
} from "@/lib/auth";
import {
  getAgentSettings,
  setAgentSettings,
  type AgentSettings,
  type AutonomyLevel,
} from "@/lib/agent/autonomy";
import { levelFor } from "@/lib/agent/claude-autopilot";
import { revertAction } from "@/lib/agent/executor";
import { runAgentForAllClients, runAgentForClient } from "@/lib/agent/run";
import { guardAction } from "@/lib/action-guard";
import { guardRow } from "@/lib/guard-row";
import { rowScope } from "@/lib/client-scope";
import { logActivity } from "@/lib/activity";
import type { TrialResult } from "@/lib/agent/trial";

/**
 * Every mutating action here re-checks that the caller may see the
 * client the action belongs to.
 *
 * The page already filters what it renders, but these are server
 * actions — public endpoints with a nicer calling convention. Without
 * this a member could approve or undo a change on any of the agency's
 * clients by guessing an id, and the change would land on a live website
 * they were never given access to.
 */
async function assertMayTouch(
  actionId: number,
): Promise<{ ok: true; action: typeof agentActions.$inferSelect } | { ok: false; error: string }> {
  const [action] = await db
    .select()
    .from(agentActions)
    .where(eq(agentActions.id, actionId))
    .limit(1);
  // Same 404-shaped answer whether it doesn't exist or isn't theirs —
  // "that change belongs to another client" confirms the client exists.
  if (!action) return { ok: false, error: "No such change." };
  if (!(await canSeeClient(await currentUser(), action.clientId))) {
    return { ok: false, error: "No such change." };
  }
  return { ok: true, action };
}

export async function saveAgentSettings(
  patch: Partial<AgentSettings>,
): Promise<AgentSettings> {
  await guardAction("edit");
  // Autonomy is a workspace-wide setting that decides whether anything
  // writes to live sites, so it is owner-or-solo territory.
  const me = await currentUser();
  if (me && !canManageSettings(me.role)) {
    throw new Error("Only the owner can change what the agent may do.");
  }
  const next = await setAgentSettings(patch);
  safeRevalidatePath("/agent/autopilot");
  return next;
}

export async function setLevel(level: AutonomyLevel): Promise<AgentSettings> {
  await guardAction("edit");
  return saveAgentSettings({ level });
}

export type RunNowResult = {
  ok: boolean;
  summary: string;
  applied: number;
  queued: number;
  failed: number;
  tasksCreated: number;
  /** Claude was started: the task its chat opens on. */
  openTaskId?: number | null;
};

export async function runNow(clientId?: number): Promise<RunNowResult> {
  await guardAction("edit", clientId);
  const settings = await getAgentSettings();
  const none = (summary: string): RunNowResult => ({
    ok: false,
    summary,
    applied: 0,
    queued: 0,
    failed: 0,
    tasksCreated: 0,
  });

  if (clientId) {
    if (!(await canSeeClient(await currentUser(), clientId))) return none("No such client.");
    const [c] = await db
      .select({ autopilotLevel: clients.autopilotLevel })
      .from(clients)
      .where(eq(clients.id, clientId))
      .limit(1);
    if (!c) return none("No such client.");
    if (levelFor(c, settings.level) === "off") {
      return none("Autopilot is off for this client. Pick a level for it first.");
    }
  } else if (settings.level === "off") {
    const anyOwn = await db
      .select({ id: clients.id })
      .from(clients)
      .where(isNotNull(clients.autopilotLevel));
    if (anyOwn.length === 0) {
      return none("The agent is turned off. Pick a level above to enable it.");
    }
  }

  // "Run now" with no client means every client the caller can see, not
  // every client in the workspace — a member pressing this shouldn't set
  // the agent loose on the rest of the agency's book.
  const scope = await visibleClientIds(await currentUser());
  const results = clientId
    ? [await runAgentForClient({ clientId, trigger: "manual", settings })]
    : scope === null
      ? await runAgentForAllClients("manual")
      : await Promise.all(
          // Sequential would be kinder to a small VPS, but a member has
          // at most a handful of clients and this is a button they are
          // watching.
          scope.map((id) =>
            runAgentForClient({ clientId: id, trigger: "manual", settings }),
          ),
        );

  safeRevalidatePath("/agent/autopilot");
  safeRevalidatePath("/tasks");

  const total = results.reduce(
    (acc, r) => ({
      applied: acc.applied + r.applied,
      queued: acc.queued + r.queued,
      failed: acc.failed + r.failed,
      tasksCreated: acc.tasksCreated + r.tasksCreated,
    }),
    { applied: 0, queued: 0, failed: 0, tasksCreated: 0 },
  );

  return {
    ok: true,
    openTaskId: results.find((r) => r.openTaskId)?.openTaskId ?? null,
    summary:
      results.length === 1
        ? results[0].summary
        : results.map((r) => r.summary).join(" "),
    ...total,
  };
}

/**
 * Approve a queued change and write it to the site.
 *
 * The queued row already holds the drafted replacement, so approving
 * doesn't re-run the model — the user is approving the exact text they
 * were shown, not a fresh generation that might differ from it.
 */
export async function approveAction(
  actionId: number,
): Promise<{ ok: boolean; error?: string }> {
  await guardRow("edit", agentActions, actionId);
  const guard = await assertMayTouch(actionId);
  if (!guard.ok) return guard;
  const action = guard.action;
  if (action.status !== "queued" && action.status !== "proposed") {
    return { ok: false, error: "That change isn't waiting for approval." };
  }
  if (!action.afterValue || !action.targetUrl) {
    return { ok: false, error: "That change has nothing to apply." };
  }

  const { executeAction } = await import("@/lib/agent/executor");
  const outcome = await executeAction({
    runId: action.runId,
    clientId: action.clientId,
    action: {
      kind: action.kind as "write_title" | "write_meta_description",
      targetUrl: action.targetUrl,
      reason: action.reason ?? "",
      risk: action.risk,
      weight: 0,
      currentValue: action.beforeValue,
    },
    newValue: action.afterValue,
    apply: true,
    siteName: "",
  });

  // The queued row has been superseded by the applied one. Marking it
  // rather than deleting keeps the trail of "this was proposed, then
  // approved by a human at this time".
  await db
    .update(agentActions)
    .set({ status: "skipped", error: "Superseded — approved and applied." })
    .where(eq(agentActions.id, actionId));

  safeRevalidatePath("/agent/autopilot");
  return outcome.status === "failed"
    ? { ok: false, error: outcome.error }
    : { ok: true };
}

export async function rejectAction(
  actionId: number,
): Promise<{ ok: boolean; error?: string }> {
  await guardRow("edit", agentActions, actionId);
  const guard = await assertMayTouch(actionId);
  if (!guard.ok) return guard;

  await db
    .update(agentActions)
    .set({ status: "skipped", error: "Rejected by you." })
    .where(eq(agentActions.id, actionId));
  safeRevalidatePath("/agent/autopilot");
  return { ok: true };
}

export async function undoAction(
  actionId: number,
): Promise<{ ok: boolean; error?: string }> {
  await guardRow("edit", agentActions, actionId);
  const guard = await assertMayTouch(actionId);
  if (!guard.ok) return guard;

  const result = await revertAction(actionId);
  safeRevalidatePath("/agent/autopilot");
  return result;
}

/**
 * Undo every change from one run. The panic button.
 *
 * Newest first, so a page edited twice in the same run ends up back at
 * its original value rather than at the intermediate one.
 */
export async function undoRun(
  runId: number,
): Promise<{ ok: boolean; undone: number; failed: number; error?: string }> {
  await guardAction("edit");
  const rows = await db
    .select({ id: agentActions.id, clientId: agentActions.clientId })
    .from(agentActions)
    .where(
      and(
        eq(agentActions.runId, runId),
        inArray(agentActions.status, ["applied", "verified"]),
      ),
    )
    .orderBy(desc(agentActions.id));

  if (rows.length === 0) return { ok: true, undone: 0, failed: 0 };

  // A run can cover several clients, so every one of them counts.
  const me = await currentUser();
  for (const clientId of new Set(rows.map((r) => r.clientId))) {
    if (!(await canSeeClient(me, clientId))) {
      return { ok: false, undone: 0, failed: 0, error: "No such run." };
    }
  }

  let undone = 0;
  let failed = 0;
  for (const r of rows) {
    const res = await revertAction(r.id);
    if (res.ok) undone++;
    else failed++;
  }

  safeRevalidatePath("/agent/autopilot");
  return { ok: failed === 0, undone, failed };
}

/**
 * Approve every waiting change of one kind, for one client.
 *
 * The caps are per run — five actions by default, twenty a day — so a
 * site with two hundred pages missing a description takes ten days at
 * the defaults, and each of those days needs somebody to come back and
 * click. The decision was made on day one. This is the clicking.
 *
 * Routed through approveAction rather than reimplementing the write, so
 * the risk gate, the revision and the verification cannot drift from
 * the single-action path — and the one that drifted would be the one
 * nobody tested.
 */
export async function approveAllOfKind(opts: {
  clientId: number;
  kind: string;
  includeNeedsReview?: boolean;
}): Promise<import("@/lib/agent/bulk").BulkResult> {
  await guardAction("edit", opts?.clientId);
  const { applyBulk } = await import("@/lib/agent/bulk");
  const result = await applyBulk({
    clientId: opts.clientId,
    kind: opts.kind,
    includeNeedsReview: opts.includeNeedsReview,
    approve: approveAction,
  });
  safeRevalidatePath("/agent/autopilot");
  safeRevalidatePath(`/clients/${opts.clientId}`);
  return result;
}

/** What is waiting, grouped by kind, for the bulk panel. */
export async function waitingByKind(
  clientId: number,
): Promise<import("@/lib/agent/bulk").BulkGroup[]> {
  await guardAction("edit", clientId);
  const { groupForBulk } = await import("@/lib/agent/bulk");
  const rows = await db
    .select({
      id: agentActions.id,
      kind: agentActions.kind,
      risk: agentActions.risk,
      status: agentActions.status,
      targetUrl: agentActions.targetUrl,
      afterValue: agentActions.afterValue,
    })
    .from(agentActions)
    .where(eq(agentActions.clientId, clientId))
    .limit(1000);
  return groupForBulk(rows);
}

/**
 * Set how far the autopilot may go on one client, and who does the work.
 * `level: null` goes back to following the workspace-wide level.
 */
export async function setClientAutopilot(
  clientId: number,
  patch: {
    level?: AutonomyLevel | null;
    engine?: "auto" | "wordpress" | "claude";
  },
): Promise<{ ok: boolean; error?: string }> {
  await guardAction("edit", clientId);
  const me = await currentUser();
  if (me && !canManageSettings(me.role)) {
    return { ok: false, error: "Only the owner can change what the agent may do." };
  }
  if (!(await canSeeClient(me, clientId))) return { ok: false, error: "No such client." };

  const set: Partial<typeof clients.$inferInsert> = {};
  if (patch.level !== undefined) {
    if (patch.level !== null && !["off", "suggest", "apply_safe", "apply_all"].includes(patch.level)) {
      return { ok: false, error: "Unknown level." };
    }
    set.autopilotLevel = patch.level;
  }
  if (patch.engine !== undefined) {
    if (!["auto", "wordpress", "claude"].includes(patch.engine)) {
      return { ok: false, error: "Unknown engine." };
    }
    set.autopilotEngine = patch.engine;
  }
  if (Object.keys(set).length === 0) return { ok: true };

  await db.update(clients).set(set).where(eq(clients.id, clientId));
  safeRevalidatePath("/agent/autopilot");
  safeRevalidatePath(`/clients/${clientId}`);
  return { ok: true };
}

/**
 * Apply a handful of queued safe changes, now, without granting the
 * agent anything.
 *
 * The autonomy prompt asks someone to decide permanently how much
 * authority this tool has over a client's live site. Measured on this
 * install, nobody answered: the level stayed on the cautious default
 * and 42 changes queued, the oldest for 68 days. "Not yet" is a
 * reasonable answer that never expires.
 *
 * So this is the smaller question — three changes, visible, each with
 * its previous value and a one-click undo, and no setting altered. See
 * lib/agent/trial.ts for the guarantees and why each one matters.
 */
export async function runTrialAction(opts?: {
  limit?: number;
  clientId?: number;
}): Promise<TrialResult> {
  await guardAction("edit", opts?.clientId);
  const { runTrial } = await import("@/lib/agent/trial");
  const result = await runTrial({
    // The real approve path, so the risk gate, the CMS write, the
    // read-back verification and the undo record are the same ones every
    // other applied change goes through.
    approve: approveAction,
    limit: opts?.limit,
    clientId: opts?.clientId,
    scope: await rowScope(agentActions.clientId),
  });

  await logActivity({
    kind: "agent.trial_run",
    level: result.failed > 0 ? "warning" : "success",
    clientId: opts?.clientId ?? null,
    message: result.summary,
  });

  safeRevalidatePath("/agent/autopilot");
  safeRevalidatePath("/");
  return result;
}

/** What to offer, and how long it has been waiting. */
export async function trialOfferAction(): Promise<{
  waiting: number;
  oldestDays: number | null;
} | null> {
  await guardAction("edit");
  const { trialOffer } = await import("@/lib/agent/trial");
  return trialOffer(await rowScope(agentActions.clientId));
}
