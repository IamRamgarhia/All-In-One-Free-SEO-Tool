/**
 * Quick-wins finder. After a client's first audit completes (and any time
 * thereafter), scans the issue list and surfaces the items that are:
 *
 *   - High impact (medium/high/critical severity)
 *   - Low effort (matches one of the well-known "trivial" issue types)
 *
 * Each match becomes a high-priority task tagged source="quick_win" so
 * the user sees a "Fix today" group at the top of their tasks board.
 *
 * The detector is deterministic and based on issue type strings — no
 * LLM call needed. Runs as part of onboarding's plan generation.
 */

import { and, desc, eq, inArray, notExists } from "drizzle-orm";
import { db } from "@/db/client";
import {
  audits,
  auditIssues,
  taskChats,
  taskChatEvents,
  tasks,
  type Task,
} from "@/db/schema";
import { logActivity } from "./activity";
import { withoutInfrastructure } from "./infrastructure-urls";

/**
 * Issue types that are nearly always trivial to fix and high impact.
 * Each one becomes a quick-win task with a specific action title.
 */
const QUICK_WIN_TYPES: Record<
  string,
  { title: (msg: string, url: string) => string; minutes: number }
> = {
  missing_title: {
    title: (_msg, url) => `Add a title tag to ${pathOf(url)}`,
    minutes: 10,
  },
  missing_meta_description: {
    title: (_msg, url) => `Write a meta description for ${pathOf(url)}`,
    minutes: 10,
  },
  long_title: {
    title: (_msg, url) => `Trim the title on ${pathOf(url)} to under 60 chars`,
    minutes: 10,
  },
  short_title: {
    title: (_msg, url) => `Lengthen the title on ${pathOf(url)} (currently <30 chars)`,
    minutes: 10,
  },
  long_meta_description: {
    title: (_msg, url) => `Trim the meta description on ${pathOf(url)} to ~155 chars`,
    minutes: 10,
  },
  missing_h1: {
    title: (_msg, url) => `Add an H1 heading to ${pathOf(url)}`,
    minutes: 10,
  },
  // multiple_h1 removed deliberately. "Use only one H1" is listed in
  // CLAUDE.md §3.7 as advice this tool will not repeat — multiple H1s
  // are valid in HTML5 and Google has said so. The crawler never
  // emitted it, so this quick win could never fire anyway; it was
  // telling nobody to do the wrong thing.
  missing_image_alt: {
    title: (_msg, url) => `Add alt text to images on ${pathOf(url)}`,
    minutes: 15,
  },
  missing_canonical: {
    title: (_msg, url) => `Add a canonical tag to ${pathOf(url)}`,
    minutes: 5,
  },
  missing_sitemap: {
    title: () => `Create and submit a sitemap.xml`,
    minutes: 15,
  },
  // invalid_sitemap removed: the crawler has no such check, so this
  // never fired. If a sitemap-validity check is added, add the quick win
  // back under whatever name the crawler actually emits.
  missing_robots_txt: {
    title: () => `Add a robots.txt file`,
    minutes: 5,
  },
  invalid_robots_txt: {
    title: () => `Fix the invalid robots.txt directives`,
    minutes: 15,
  },
  missing_og_tags: {
    title: (_msg, url) => `Add Open Graph tags to ${pathOf(url)}`,
    minutes: 15,
  },
  missing_schema: {
    title: (_msg, url) => `Add structured-data schema to ${pathOf(url)}`,
    minutes: 25,
  },
  broken_link: {
    title: (msg, url) =>
      `Fix the broken link on ${pathOf(url)}${msg ? ` (${msg.slice(0, 80)})` : ""}`,
    minutes: 10,
  },
  redirect_chain: {
    title: (_msg, url) => `Collapse the redirect chain on ${pathOf(url)}`,
    minutes: 10,
  },
  no_https: {
    title: () => `Enable HTTPS / fix mixed-content issues`,
    minutes: 60,
  },
};

function pathOf(url: string): string {
  try {
    return new URL(url).pathname || "/";
  } catch {
    return url;
  }
}

const SEVERITY_WEIGHT = { critical: 4, high: 3, medium: 2 } as const;

/**
 * The findings that qualify as quick wins, most severe first.
 *
 * Low severity is out, as the header of this file has always said. Every
 * task built from these is given high priority and called high impact,
 * but the filter let low findings through, so a long meta description or
 * missing Open Graph tags landed in "Fix today" as exactly that. An
 * unrecognised severity is out too, rather than scored as the lowest.
 */
export function rankQuickWins<T extends { type: string; severity: string }>(
  issues: readonly T[],
): (T & { score: number })[] {
  return issues
    .filter((i) => QUICK_WIN_TYPES[i.type] && i.severity in SEVERITY_WEIGHT)
    .map((i) => ({
      ...i,
      score: SEVERITY_WEIGHT[i.severity as keyof typeof SEVERITY_WEIGHT],
    }))
    .sort((a, b) => b.score - a.score);
}

/**
 * Attribution columns are omitted too: these tasks are generated from an
 * audit, not by a person, so they start unassigned and whoever picks one
 * up claims it. Requiring a userId here would mean inventing one.
 */
export type QuickWinTask = Omit<
  Task,
  "id" | "createdAt" | "updatedAt" | "assignedUserId" | "completedByUserId"
>;

const rationale =
  "Quick win from the latest audit — high impact, low effort. Fix these first to unlock the bigger work.";

/**
 * Build (but do not insert) the list of quick-win tasks for a client
 * based on the latest completed audit.
 */
export async function buildQuickWinTasks(opts: {
  clientId: number;
  startDate?: Date;
  /** Cap the number of quick-wins to keep the "Fix today" list short. */
  limit?: number;
}): Promise<QuickWinTask[]> {
  return latestQuickWins(opts) ?? [];
}

function latestQuickWins(opts: { clientId: number; startDate?: Date; limit?: number }) {
  const limit = opts.limit ?? 10;
  const start = opts.startDate ?? new Date();

  const latest = db
    .select({ id: audits.id })
    .from(audits)
    .where(
      and(eq(audits.clientId, opts.clientId), eq(audits.status, "completed"), eq(audits.kind, "crawler")),
    )
    .orderBy(desc(audits.completedAt), desc(audits.id))
    .get();
  if (!latest) return null;

  // Infrastructure rows out — this produced "Write a meta description for
  // /cdn-cgi/l/email-protection" as a "Fix today" quick win.
  const issues = withoutInfrastructure(
    db
      .select({
        type: auditIssues.type,
        severity: auditIssues.severity,
        message: auditIssues.message,
        url: auditIssues.url,
      })
      .from(auditIssues)
      .where(
        and(
          eq(auditIssues.auditId, latest.id),
          eq(auditIssues.status, "new"),
        ),
      )
      .all(),
  );

  const scored = rankQuickWins(issues);

  // Dedupe: only one task per (type, url) pair so we don't spam if the
  // same issue lands on a hundred URLs.
  const seen = new Set<string>();
  const out: QuickWinTask[] = [];
  for (const i of scored) {
    if (out.length >= limit) break;
    const cfg = QUICK_WIN_TYPES[i.type];
    if (!cfg) continue;
    const dedupeKey = `quick:${i.type}:${i.url}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    out.push({
      clientId: opts.clientId,
      title: cfg.title(i.message, i.url),
      description: i.url,
      whyItMatters: rationale,
      priority: "high",
      status: "todo",
      dueDate: new Date(start.getTime() + 86_400_000),
      recurringInterval: null,
      estimatedMinutes: cfg.minutes,
      actualMinutes: null,
      toolPath: "/keywords",
      source: "quick_win",
      sourceRef: dedupeKey,
    });
  }

  return out;
}

// Older runs stored only the date. Recover the finding from the original
// label and URL, ignoring the changing error message on broken links.
function originalType({ description, title }: Task) {
  if (!description) return;
  return Object.keys(QUICK_WIN_TYPES).find((type) => {
    const label = QUICK_WIN_TYPES[type].title("", description);
    return title === label || (type === "broken_link" && title.startsWith(label + " ("));
  });
}

// SQLite timestamps have second precision, so check editable fields too.
function untouched(task: Task, type: string) {
  return (
    task.status === "todo" && task.updatedAt.getTime() === task.createdAt.getTime() &&
    task.priority === "high" && task.whyItMatters === rationale &&
    task.estimatedMinutes === QUICK_WIN_TYPES[type].minutes &&
    task.actualMinutes === null && task.recurringInterval === null &&
    task.assignedUserId === null && task.completedByUserId === null &&
    task.toolPath === "/keywords" &&
    task.dueDate?.getTime() === task.createdAt.getTime() + 86_400_000
  );
}

export async function applyQuickWins(opts: {
  clientId: number;
  limit?: number;
}): Promise<{ created: number }> {
  const created = db.transaction((tx) => {
    const startDate = new Date();
    const candidates = latestQuickWins({ ...opts, startDate });
    if (!candidates) return 0;

    const pending = new Map(candidates.map((t) => [t.sourceRef, t]));
    const open = tx.select().from(tasks).where(and(
      eq(tasks.clientId, opts.clientId),
      eq(tasks.source, "quick_win"),
      inArray(tasks.status, ["todo", "in_progress"]),
    )).all();
    const stale: number[] = [];
    for (const task of open) {
      const type = originalType(task);
      const inferred = type && `quick:${type}:${task.description}`;
      const ref = task.sourceRef?.startsWith("quick:") ? task.sourceRef : inferred;
      if (!ref || pending.delete(ref)) continue;
      if (type && ref === inferred && untouched(task, type)) stale.push(task.id);
    }

    if (stale.length) {
      // Both tables cascade on deletion, including standalone attachments.
      tx.delete(tasks).where(and(
        inArray(tasks.id, stale),
        notExists(tx.select().from(taskChats).where(eq(taskChats.taskId, tasks.id))),
        notExists(tx.select().from(taskChatEvents).where(eq(taskChatEvents.taskId, tasks.id))),
      )).run();
    }
    if (pending.size) {
      tx.insert(tasks).values(Array.from(pending.values(), (task) => ({
        ...task, createdAt: startDate, updatedAt: startDate,
      }))).run();
    }
    return pending.size;
  }, { behavior: "immediate" });
  if (!created) return { created };

  await logActivity({
    kind: "task.created",
    message: `Added ${created} quick-win tasks from the latest audit.`,
    level: "success",
    clientId: opts.clientId,
    entityType: "quick_wins",
  });

  return { created };
}

/**
 * Helper for the dashboard: how many open quick-win tasks does this
 * client currently have? Used to render the "Fix today" badge.
 */
export async function countOpenQuickWins(clientId: number): Promise<number> {
  const { sql, eq: drizzleEq, and: drizzleAnd } = await import("drizzle-orm");
  const rows = await db
    .select({ id: tasks.id })
    .from(tasks)
    .where(
      drizzleAnd(
        drizzleEq(tasks.clientId, clientId),
        drizzleEq(tasks.source, "quick_win"),
        drizzleEq(tasks.status, "todo"),
      ),
    );
  void sql;
  return rows.length;
}
