/**
 * What this tool exposes to an AI assistant over MCP.
 *
 * The point isn't to be another Search Console wrapper — there are a
 * dozen of those. It's that this install already holds a *joined*
 * history: crawl findings, rank movements from two different sources,
 * AI-citation checks, and a log of every change the agent made to the
 * live site. Answering "why did this page drop" needs all of that in one
 * place, and that is what we have and a single-API wrapper doesn't.
 *
 * Two rules run through every handler here.
 *
 * **Provenance travels with the number.** Every row that came from
 * somewhere says where, and how old it is. A model handed a bare "12"
 * will confidently call it today's Google position; it might be a
 * three-week-old scrape from our IP, or an impression-weighted average
 * from GSC, and those are not the same claim. The UI already carries
 * this (`ConfidenceBadge`, `FreshnessBadge`, `source` on rankings) and
 * dropping it at the MCP boundary would undo that work at exactly the
 * moment it matters most.
 *
 * **Writing reuses the agent's gates, it does not invent new ones.**
 * There is deliberately no `set_title` tool. The only way to change a
 * site from here is to ask the agent to run, which means autonomy
 * levels, per-run and per-day caps, cooldowns, risk classification and
 * the recorded undo all still apply. A second permission system would
 * be a second thing to get wrong, on the path that edits live websites.
 */

import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import {
  appendResearchLog,
  getClientContext,
  updateCuratedContext,
  type CuratedPatch,
} from "@/lib/client-knowledge";
import {
  listReviewQueue,
  reviewCounts,
  saveDraftReply,
  sendReply,
} from "@/lib/gbp-review-queue";
import {
  fetchGscPerformance,
  inspectGscUrl,
  listGscSitemaps,
} from "@/lib/google-oauth";
import {
  comparableWindows,
  comparePeriods,
  summariseInspections,
  topPagesByImpressions,
  windowTotals,
} from "@/lib/gsc-insights";
import { comparePositions } from "@/lib/rank-comparison";
import { db } from "@/db/client";
import {
  agentActions,
  agentRuns,
  aiVisibilityChecks,
  auditIssues,
  audits,
  clients,
  keywordRankings,
  keywords,
  publishQueue,
  tasks,
} from "@/db/schema";
import { buildBlogMarkdown } from "@/lib/blog-export";
import { buildTaskBrief } from "@/lib/task-brief";
import { applyTaskStatus } from "@/lib/task-status-change";

export type McpToolResult = { ok: true; data: unknown } | { ok: false; error: string };

/** How stale something is, in words rather than a raw timestamp. */
function freshness(at: Date | null | undefined): string {
  if (!at) return "unknown age";
  const days = Math.floor((Date.now() - at.getTime()) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`;
  return `${Math.floor(days / 30)} months ago`;
}

/**
 * What a rank number actually is — from RANK_SOURCES, not restated here.
 *
 * This was a two-way ternary that treated everything except "gsc" as a
 * browser scrape. The moment SearXNG and Brave joined the chain it
 * would have described both as "the position this server was shown",
 * which is wrong about where the number came from and wrong about how
 * much to trust it.
 */
import { rankProvenance } from "@/lib/serp/sources";
import { getAiUsageSummary } from "@/lib/ai-usage-summary";
import { checkMonthlyCap } from "@/lib/ai-usage";

async function resolveClient(clientId: number) {
  const [c] = await db.select().from(clients).where(eq(clients.id, clientId)).limit(1);
  return c ?? null;
}

// =====================================================================
// Read tools
// =====================================================================

export async function listClients(): Promise<McpToolResult> {
  const rows = await db
    .select({
      id: clients.id,
      name: clients.name,
      url: clients.url,
      niche: clients.niche,
      localPath: clients.localPath,
    })
    .from(clients)
    .orderBy(clients.name);

  if (rows.length === 0) {
    return {
      ok: true,
      data: {
        clients: [],
        note: "No sites are set up in this install yet. Add one in the web UI before asking for data about it.",
      },
    };
  }
  return { ok: true, data: { clients: rows } };
}

export async function getClientOverview(clientId: number): Promise<McpToolResult> {
  const client = await resolveClient(clientId);
  if (!client) return { ok: false, error: `No client with id ${clientId}.` };

  const [latestAudit] = await db
    .select()
    .from(audits)
    .where(and(eq(audits.clientId, clientId), eq(audits.status, "completed"), eq(audits.kind, "crawler")))
    .orderBy(desc(audits.id))
    .limit(1);

  const severityCounts = latestAudit
    ? await db
        .select({
          severity: auditIssues.severity,
          n: sql<number>`count(*)`,
        })
        .from(auditIssues)
        .where(
          and(
            eq(auditIssues.auditId, latestAudit.id),
            eq(auditIssues.status, "new"),
          ),
        )
        .groupBy(auditIssues.severity)
    : [];

  const trackedKeywords = await db
    .select({ n: sql<number>`count(*)` })
    .from(keywords)
    .where(eq(keywords.clientId, clientId));

  return {
    ok: true,
    data: {
      client: { id: client.id, name: client.name, url: client.url },
      audit: latestAudit
        ? {
            score: latestAudit.score,
            pagesCrawled: latestAudit.pagesCrawled,
            openIssuesBySeverity: Object.fromEntries(
              severityCounts.map((s) => [s.severity, s.n]),
            ),
            ranAt: latestAudit.completedAt,
            freshness: freshness(latestAudit.completedAt),
            provenance:
              latestAudit.pagesCrawled === null
                ? "Page count unknown — this audit predates the column that records it. Do not infer a crawl size."
                : `Our own crawler, ${latestAudit.pagesCrawled} pages.`,
          }
        : {
            note: "No completed audit for this client yet. Anything about its technical health would be a guess.",
          },
      keywordsTracked: trackedKeywords[0]?.n ?? 0,
      searchConsoleConnected: Boolean(client.gscProperty),
      cmsConnected: Boolean(client.wpEndpoint),
    },
  };
}

export async function listAuditIssues(opts: {
  clientId: number;
  severity?: string;
  type?: string;
  limit?: number;
}): Promise<McpToolResult> {
  const client = await resolveClient(opts.clientId);
  if (!client) return { ok: false, error: `No client with id ${opts.clientId}.` };

  const [latestAudit] = await db
    .select()
    .from(audits)
    .where(and(eq(audits.clientId, opts.clientId), eq(audits.status, "completed"), eq(audits.kind, "crawler")))
    .orderBy(desc(audits.id))
    .limit(1);

  if (!latestAudit) {
    return {
      ok: true,
      data: {
        issues: [],
        note: "No completed audit for this client. Run one in the web UI first.",
      },
    };
  }

  const filters = [
    eq(auditIssues.auditId, latestAudit.id),
    eq(auditIssues.status, "new"),
  ];
  if (opts.severity) filters.push(eq(auditIssues.severity, opts.severity as never));
  if (opts.type) filters.push(eq(auditIssues.type, opts.type));

  const rows = await db
    .select({
      type: auditIssues.type,
      severity: auditIssues.severity,
      url: auditIssues.url,
      message: auditIssues.message,
    })
    .from(auditIssues)
    .where(and(...filters))
    .limit(Math.min(opts.limit ?? 50, 200));

  return {
    ok: true,
    data: {
      issues: rows,
      auditRan: freshness(latestAudit.completedAt),
      provenance: "Our own crawler. Findings are rule-based, not model output.",
      // A truncated list read as a complete one is how "you have 12
      // issues" gets said about a site with 300.
      truncated: rows.length === Math.min(opts.limit ?? 50, 200),
    },
  };
}

export async function getKeywordRankings(opts: {
  clientId: number;
  days?: number;
  limit?: number;
}): Promise<McpToolResult> {
  const client = await resolveClient(opts.clientId);
  if (!client) return { ok: false, error: `No client with id ${opts.clientId}.` };

  const since = new Date(Date.now() - (opts.days ?? 30) * 86_400_000);

  const kws = await db
    .select({ id: keywords.id, query: keywords.query, country: keywords.country })
    .from(keywords)
    .where(eq(keywords.clientId, opts.clientId))
    .limit(Math.min(opts.limit ?? 50, 200));

  if (kws.length === 0) {
    return {
      ok: true,
      data: { keywords: [], note: "No keywords are tracked for this client." },
    };
  }

  const ranks = await db
    .select()
    .from(keywordRankings)
    .where(
      and(
        inArray(
          keywordRankings.keywordId,
          kws.map((k) => k.id),
        ),
        gte(keywordRankings.checkedAt, since),
      ),
    )
    .orderBy(desc(keywordRankings.checkedAt));

  const byKeyword = new Map<number, typeof ranks>();
  for (const r of ranks) {
    const list = byKeyword.get(r.keywordId) ?? [];
    list.push(r);
    byKeyword.set(r.keywordId, list);
  }

  return {
    ok: true,
    data: {
      keywords: kws.map((k) => {
        const history = byKeyword.get(k.id) ?? [];
        const latest = history[0];
        const oldest = history[history.length - 1];
        // Movement only where both ends came from the same source. A
        // "rise" that is really a switch from scrape to GSC is an
        // invented result, and it reads exactly like a real one.
        //
        // This was the only place in the app that honoured that rule,
        // written inline. It now shares lib/rank-comparison.ts with the
        // rank-drop notification and the volatility score, which did
        // not. `gain` is positive for an improvement, which is the sign
        // this field has always had.
        const movement = comparePositions(oldest, latest);
        return {
          query: k.query,
          country: k.country,
          latestPosition: latest?.position ?? null,
          checkedAt: latest?.checkedAt ?? null,
          freshness: freshness(latest?.checkedAt),
          change: movement.gain,
          changeNote: movement.note,
          source: latest?.source ?? null,
          provenance: latest ? rankProvenance(latest.source) : "never checked",
        };
      }),
    },
  };
}

export async function getAiVisibility(opts: {
  clientId: number;
  limit?: number;
}): Promise<McpToolResult> {
  const client = await resolveClient(opts.clientId);
  if (!client) return { ok: false, error: `No client with id ${opts.clientId}.` };

  const kws = await db
    .select({ id: keywords.id, query: keywords.query })
    .from(keywords)
    .where(eq(keywords.clientId, opts.clientId));
  if (kws.length === 0) {
    return { ok: true, data: { checks: [], note: "No keywords tracked." } };
  }

  const rows = await db
    .select()
    .from(aiVisibilityChecks)
    .where(
      inArray(
        aiVisibilityChecks.keywordId,
        kws.map((k) => k.id),
      ),
    )
    .orderBy(desc(aiVisibilityChecks.id))
    .limit(Math.min(opts.limit ?? 40, 100));

  return {
    ok: true,
    data: {
      checks: rows.map((r) => ({
        provider: r.provider,
        prompt: r.prompt,
        citations: r.citations ?? [],
        grounding: r.grounding,
        // The distinction most tools blur, and the one that decides
        // whether the answer means anything about AI *search*.
        groundingMeans:
          r.grounding === "live"
            ? "The model searched the web for this answer, so the citations are real fetched sources."
            : "The model answered from memory without searching. This says what it absorbed in training, not what AI search shows today.",
      })),
    },
  };
}

/**
 * Who AI assistants cite for this site's topics, and how often it isn't
 * the site itself.
 *
 * The question the dedicated GEO tools sell on. Grounded answers only —
 * see ai-citation-landscape.ts for why mixing in model-memory answers
 * produces a number that describes neither thing.
 */
export async function getCitationLandscape(opts: {
  clientId: number;
  limit?: number;
}): Promise<McpToolResult> {
  const client = await resolveClient(opts.clientId);
  if (!client) return { ok: false, error: `No client with id ${opts.clientId}.` };

  const kws = await db
    .select({ id: keywords.id })
    .from(keywords)
    .where(eq(keywords.clientId, opts.clientId));
  if (kws.length === 0) {
    return {
      ok: true,
      data: {
        note: "No keywords are tracked for this client, so no AI visibility checks exist to aggregate.",
      },
    };
  }

  const rows = await db
    .select({
      provider: aiVisibilityChecks.provider,
      prompt: aiVisibilityChecks.prompt,
      citations: aiVisibilityChecks.citations,
      grounding: aiVisibilityChecks.grounding,
    })
    .from(aiVisibilityChecks)
    .where(
      inArray(
        aiVisibilityChecks.keywordId,
        kws.map((k) => k.id),
      ),
    )
    .orderBy(desc(aiVisibilityChecks.id))
    .limit(Math.min(opts.limit ?? 300, 1000));

  const { summariseCitations } = await import("../ai-citation-landscape");
  const landscape = summariseCitations(
    rows.map((r) => ({
      provider: r.provider,
      prompt: r.prompt,
      citations: r.citations,
      grounding: r.grounding,
    })),
    client.url,
  );

  return { ok: true, data: landscape };
}

export async function listAgentActions(opts: {
  clientId: number;
  limit?: number;
}): Promise<McpToolResult> {
  const client = await resolveClient(opts.clientId);
  if (!client) return { ok: false, error: `No client with id ${opts.clientId}.` };

  const rows = await db
    .select()
    .from(agentActions)
    .where(eq(agentActions.clientId, opts.clientId))
    .orderBy(desc(agentActions.id))
    .limit(Math.min(opts.limit ?? 30, 100));

  return {
    ok: true,
    data: {
      actions: rows.map((a) => ({
        id: a.id,
        kind: a.kind,
        status: a.status,
        targetUrl: a.targetUrl,
        reason: a.reason,
        before: a.beforeValue,
        after: a.afterValue,
        error: a.error,
        appliedAt: a.appliedAt,
        // Whether revert_agent_action would actually work, rather than
        // leaving the model to guess from the status.
        reversible:
          (a.status === "applied" || a.status === "verified") &&
          (a.cmsRevisionId !== null || (a.beforeValue !== null && Boolean(a.targetRef))),
      })),
    },
  };
}

// =====================================================================
// Write tools — everything goes through the agent's own gates
// =====================================================================

export async function runAgent(clientId: number): Promise<McpToolResult> {
  const client = await resolveClient(clientId);
  if (!client) return { ok: false, error: `No client with id ${clientId}.` };

  const { getAgentSettings } = await import("../agent/autonomy");
  const settings = await getAgentSettings();

  const { runAgentForClient } = await import("../agent/run");
  const result = await runAgentForClient({ clientId, trigger: "manual" });

  return {
    ok: true,
    data: {
      summary: result.summary,
      planned: result.planned,
      applied: result.applied,
      queued: result.queued,
      skipped: result.skipped,
      failed: result.failed,
      tasksCreated: result.tasksCreated,
      autonomyLevel: settings.level,
      // Says plainly why nothing was written, so "applied: 0" doesn't
      // read as a malfunction when it is the configured behaviour.
      autonomyMeans:
        settings.level === "off"
          ? "The agent is turned off. It planned nothing and changed nothing."
          : settings.level === "suggest"
            ? "Suggest-only: changes were proposed for a human to approve, and nothing was written to the live site. This is the default."
            : settings.level === "apply_safe"
              ? "Safe fixes were applied automatically; judgement calls, including anything that edits article text, were queued for review."
              : "All fixes were applied automatically, including ones that edit article content.",
    },
  };
}

export async function revertAgentActionById(
  actionId: number,
): Promise<McpToolResult> {
  const { revertAction } = await import("../agent/executor");
  const r = await revertAction(actionId);
  if (!r.ok) return { ok: false, error: r.error };
  return {
    ok: true,
    data: { reverted: actionId, note: "The previous value was restored on the live site." },
  };
}

export async function getRecentAgentRuns(opts: {
  clientId: number;
  limit?: number;
}): Promise<McpToolResult> {
  const rows = await db
    .select()
    .from(agentRuns)
    .where(eq(agentRuns.clientId, opts.clientId))
    .orderBy(desc(agentRuns.id))
    .limit(Math.min(opts.limit ?? 10, 50));

  return {
    ok: true,
    data: {
      runs: rows.map((r) => ({
        id: r.id,
        startedAt: r.startedAt,
        finishedAt: r.finishedAt,
        mode: r.mode,
        summary: r.summary,
        error: r.error,
      })),
    },
  };
}

// =====================================================================
// Fixes the caller's own model writes
// =====================================================================

/**
 * Work the agent has decided on but has no words for.
 *
 * This is the whole point of connecting a subscription rather than
 * buying an API key. The agent still decides WHAT to change and WHY —
 * that comes from measurable audit findings, and no model is asked for
 * an opinion about it. What it cannot do without a model of its own is
 * write the replacement title. So it asks the caller's.
 *
 * The response carries the rules the text must satisfy, so a client can
 * meet them first time instead of guessing and being refused.
 */
export async function listProposedFixes(opts: {
  clientId: number;
  limit?: number;
}): Promise<McpToolResult> {
  const client = await resolveClient(opts.clientId);
  if (!client) return { ok: false, error: `No client with id ${opts.clientId}.` };

  const { draftRulesFor } = await import("../agent/executor");

  const rows = await db
    .select()
    .from(agentActions)
    .where(
      and(
        eq(agentActions.clientId, opts.clientId),
        eq(agentActions.status, "proposed"),
      ),
    )
    .orderBy(desc(agentActions.id))
    .limit(Math.min(opts.limit ?? 20, 50));

  const awaiting = rows.filter((r) => r.afterValue === null);

  if (awaiting.length === 0) {
    return {
      ok: true,
      data: {
        fixes: [],
        note:
          rows.length > 0
            ? "Everything proposed already has text written and is waiting for approval in the app."
            : "Nothing is waiting. Run the agent first with run_agent — it finds the work; this tool is where you supply the wording.",
      },
    };
  }

  return {
    ok: true,
    data: {
      fixes: awaiting.map((r) => ({
        fixId: r.id,
        kind: r.kind,
        page: r.targetUrl,
        whyItNeedsChanging: r.reason,
        currentValue: r.beforeValue,
        // The same rules our own drafts are held to. A value that breaks
        // them is refused whoever wrote it.
        rules: draftRulesFor(r.kind) ?? "No specific rules for this kind.",
      })),
      howToApply:
        "Write the replacement, then call apply_fix with the fixId and your text. It is checked against the rules above, written to the site, read back to confirm, and recorded so it can be undone.",
    },
  };
}

/**
 * Apply text the caller's model wrote.
 *
 * Everything that makes a write safe stays on this side: the length and
 * quality rules, reading the previous value, verifying by reading the
 * page back, and recording the undo. The only thing that moved is where
 * the words came from.
 *
 * That matters because a model asked for a replacement title returns a
 * plausible one every time, including a 95-character one for a page
 * whose problem was that the title was too long. Trusting the caller to
 * self-police would reintroduce exactly the bug the agent's own
 * validation exists to prevent.
 */
export async function applyProposedFix(opts: {
  fixId: number;
  newValue: string;
}): Promise<McpToolResult> {
  const [row] = await db
    .select()
    .from(agentActions)
    .where(eq(agentActions.id, opts.fixId))
    .limit(1);

  if (!row) return { ok: false, error: `No proposed fix with id ${opts.fixId}.` };
  if (row.status !== "proposed") {
    return {
      ok: false,
      error: `That fix is "${row.status}", not waiting for text. Use list_proposed_fixes to see what is.`,
    };
  }
  if (row.afterValue !== null) {
    return {
      ok: false,
      error:
        "That fix already has text and is waiting for approval in the app — applying it from here would bypass that review.",
    };
  }

  const { validateDraftedValue, executeAction } = await import("../agent/executor");

  const checked = validateDraftedValue(row.kind, opts.newValue);
  if (!checked.ok) {
    return {
      ok: false,
      error: `${checked.error} Write a replacement that satisfies the rules and call apply_fix again.`,
    };
  }

  const client = await resolveClient(row.clientId);
  if (!client) return { ok: false, error: "That client no longer exists." };

  // Hand it to the same executor the scheduler uses. Reusing it is the
  // point: undo, verification and the CMS quirks are all handled there,
  // and a second write path would be a second thing to get wrong on the
  // one code path that edits live websites.
  const outcome = await executeAction({
    runId: row.runId,
    clientId: row.clientId,
    action: {
      kind: row.kind as never,
      targetUrl: row.targetUrl ?? "",
      reason: row.reason ?? "",
      risk: row.risk,
      weight: 0,
      currentValue: row.beforeValue,
      targetRef: row.targetRef ?? undefined,
    },
    newValue: checked.value,
    apply: true,
    siteName: client.name,
  });

  // The proposal has been acted on; executeAction wrote its own row.
  // Leaving this one "proposed" would offer the same fix again forever.
  await db
    .update(agentActions)
    .set({
      status: outcome.status === "failed" ? "failed" : "applied",
      afterValue: checked.value,
      error: outcome.error ?? null,
    })
    .where(eq(agentActions.id, opts.fixId));

  if (outcome.status === "failed") {
    return { ok: false, error: outcome.error ?? "The CMS rejected the change." };
  }

  return {
    ok: true,
    data: {
      applied: true,
      status: outcome.status,
      // "verified" means we read the page back and saw it. "applied"
      // means the CMS accepted it and the read-back didn't confirm —
      // usually a cache. The caller should not report these as the same.
      verified: outcome.status === "verified",
      wrote: checked.value,
      previousValue: row.beforeValue,
      undoWith: `revert_agent_action with actionId ${outcome.actionId}`,
    },
  };
}

// =====================================================================
// What we know about the business
// =====================================================================

/**
 * Everything known about a client's business, and where each part came
 * from.
 *
 * The provenance is not decoration here, it is the whole point. An
 * assistant handed "manufacturer of adhesive tape" with no source treats
 * a guess and a stated fact identically, and the guess is the one that
 * produces a confident wrong title. So the read half and the curated
 * half arrive as separate objects and stay that way.
 */
export async function getClientKnowledge(opts: {
  clientId: number;
  researchLimit?: number;
}): Promise<McpToolResult> {
  const client = await resolveClient(opts.clientId);
  if (!client) return { ok: false, error: `No client with id ${opts.clientId}.` };

  const view = await getClientContext(opts.clientId, {
    researchLimit: Math.min(Math.max(opts.researchLimit ?? 20, 1), 50),
  });

  return {
    ok: true,
    data: {
      client: { id: client.id, name: client.name, url: client.url, niche: client.niche },
      confirmedByAPerson: view.curated
        ? {
            businessOverview: view.curated.businessOverview,
            audience: view.curated.audience,
            keyPages: view.curated.keyPages,
            notes: view.curated.notes,
            lastWrittenBy: view.curated.curatedBy,
            lastWritten: freshness(view.curated.curatedAt),
          }
        : null,
      readFromTheSite: view.site
        ? {
            howTheSiteDescribesItself: view.site.selfDescription,
            // Confidence travels with every term. A term one heading
            // mentioned once is not the same claim as one the nav, the
            // title and the Product schema all agree on, and a model
            // given a bare list cannot tell them apart.
            products: view.site.products,
            confidenceScale:
              "0-100. 45 and above means more than one part of the site agreed; below that it appeared once, in one place.",
            pagesRead: view.site.pagesRead,
            lastRead: freshness(view.site.readAt),
            note: view.site.note,
          }
        : null,
      alreadyLookedInto: view.research.map((r) => ({
        summary: r.summary,
        by: r.source,
        when: freshness(r.createdAt),
      })),
      note:
        !view.curated && !view.site
          ? "Nothing is known about this business yet. Reading the site happens during keyword discovery; anything you establish yourself, write back with update_client_knowledge so the next session does not work it out again."
          : undefined,
    },
  };
}

/**
 * Record what you concluded about the business.
 *
 * Writes only the half a person or an agent owns. It cannot reach the
 * columns a site read fills, and a site read cannot reach these — which
 * is what keeps a scheduled crawl from quietly erasing a correction
 * somebody typed.
 */
export async function updateClientKnowledge(opts: {
  clientId: number;
  businessOverview?: string | null;
  audience?: string | null;
  notes?: string | null;
  keyPages?: { url: string; why?: string }[];
  by?: string;
}): Promise<McpToolResult> {
  const client = await resolveClient(opts.clientId);
  if (!client) return { ok: false, error: `No client with id ${opts.clientId}.` };

  const patch: CuratedPatch = {};
  // Only fields actually supplied are touched. A caller that knows one
  // thing should not have to restate the rest, and an omitted field
  // must never read as "clear this".
  if ("businessOverview" in opts) patch.businessOverview = trimmed(opts.businessOverview, 2000);
  if ("audience" in opts) patch.audience = trimmed(opts.audience, 1000);
  if ("notes" in opts) patch.notes = trimmed(opts.notes, 4000);
  if (opts.keyPages) {
    patch.keyPages = opts.keyPages
      .filter((p) => typeof p.url === "string" && /^https?:\/\//i.test(p.url))
      .slice(0, 40)
      .map((p) => ({ url: p.url.trim(), why: trimmed(p.why, 300) ?? undefined }));
  }

  if (Object.keys(patch).length === 0) {
    return {
      ok: false,
      error:
        "Nothing to write. Supply at least one of businessOverview, audience, notes or keyPages.",
    };
  }

  const view = await updateCuratedContext(opts.clientId, patch, opts.by?.trim() || "mcp");
  return {
    ok: true,
    data: {
      written: Object.keys(patch),
      confirmedByAPerson: view.curated,
      note: "Stored. A site read will not overwrite this.",
    },
  };
}

/** Add a line to what has already been looked into for this client. */
export async function logClientResearch(opts: {
  clientId: number;
  summary: string;
  by?: string;
}): Promise<McpToolResult> {
  const client = await resolveClient(opts.clientId);
  if (!client) return { ok: false, error: `No client with id ${opts.clientId}.` };

  const line = trimmed(opts.summary, 500);
  if (!line) return { ok: false, error: "The summary is empty." };

  await appendResearchLog(opts.clientId, line, opts.by?.trim() || "mcp");
  return {
    ok: true,
    data: {
      logged: line,
      note: "Read this back with get_client_knowledge before repeating work.",
    },
  };
}

/** Null for absent or blank, so a cleared field and an omitted one differ. */
function trimmed(v: string | null | undefined, max: number): string | null {
  if (v == null) return null;
  const s = v.replace(/\s+/g, " ").trim().slice(0, max);
  return s || null;
}

// =====================================================================
// Business Profile reviews
// =====================================================================

/**
 * The review backlog for a client's Google Business Profile.
 *
 * Reads what is stored, never Google. An assistant asking "what needs
 * answering" should get the same answer the screen shows, and a live
 * fetch here would return whatever fifty reviews the API felt like
 * returning — a different set each call, which is not a queue.
 *
 * Says plainly when nothing has been pulled. Zero unanswered because
 * everything is answered, and zero because nobody has ever looked, are
 * the same number and opposite facts.
 */
export async function getReviewBacklog(opts: {
  clientId: number;
  filter?: "unanswered" | "drafted" | "answered" | "all";
  limit?: number;
}): Promise<McpToolResult> {
  const client = await resolveClient(opts.clientId);
  if (!client) return { ok: false, error: `No client with id ${opts.clientId}.` };

  const counts = await reviewCounts(opts.clientId);
  if (counts.total === 0) {
    return {
      ok: true,
      data: {
        client: { id: client.id, name: client.name },
        reviews: [],
        note: client.gbpLocationName
          ? "No reviews have been pulled from Google yet. Open the review desk in the app and press 'Pull reviews'."
          : "This client has no Business Profile listing selected, so reviews have never been pulled. That is not the same as having no reviews.",
      },
    };
  }

  const rows = await listReviewQueue({
    clientId: opts.clientId,
    filter: opts.filter ?? "unanswered",
    limit: Math.min(Math.max(opts.limit ?? 20, 1), 100),
  });

  return {
    ok: true,
    data: {
      client: { id: client.id, name: client.name },
      counts: {
        held: counts.total,
        needingAReply: counts.unanswered,
        ofThoseRatedThreeOrLess: counts.unansweredNegative,
        draftedNotSent: counts.drafted,
        // Named apart on purpose. A reply typed into Google's own app is
        // a reply, and counting it as ours would let this tool claim
        // work it did not do.
        repliedByThisTool: counts.sentByUs,
        repliedSomewhereElse: counts.answeredElsewhere,
        averageRating: counts.averageRating,
      },
      reviews: rows.map((r) => ({
        reviewId: r.reviewId,
        reviewer: r.reviewerName,
        stars: r.starRating,
        text: r.comment,
        left: freshness(r.createTime),
        replyOnGoogle: r.replyComment,
        replySentByThisTool: Boolean(r.sentAt),
        ourUnsentDraft: r.draftReply,
        noLongerOnGoogle: Boolean(r.removedAt),
      })),
      howToReply:
        "Write the reply yourself and call reply_to_review. It goes straight to Google under the business's name, so read the review first and do not promise anything the business has not authorised.",
    },
  };
}

/**
 * Publish a reply to one review.
 *
 * Goes live on Google immediately, under the business's name. There is
 * no draft state here on purpose — `save_review_draft` exists for that,
 * and collapsing the two would mean an assistant exploring the backlog
 * could publish by accident.
 */
export async function replyToReview(opts: {
  clientId: number;
  reviewId: string;
  text: string;
}): Promise<McpToolResult> {
  const client = await resolveClient(opts.clientId);
  if (!client) return { ok: false, error: `No client with id ${opts.clientId}.` };

  const res = await sendReply({
    clientId: opts.clientId,
    reviewId: opts.reviewId,
    text: opts.text,
  });
  if (!res.ok) return { ok: false, error: res.error };

  return {
    ok: true,
    data: {
      reviewId: opts.reviewId,
      published: true,
      note: "Live on Google now, under the business's name. Replies can be replaced by sending another, but not withdrawn.",
    },
  };
}

/** Store a reply for a person to read before it is sent. */
export async function saveReviewDraft(opts: {
  clientId: number;
  reviewId: string;
  text: string;
}): Promise<McpToolResult> {
  const client = await resolveClient(opts.clientId);
  if (!client) return { ok: false, error: `No client with id ${opts.clientId}.` };

  await saveDraftReply({
    clientId: opts.clientId,
    reviewId: opts.reviewId,
    text: opts.text,
  });
  return {
    ok: true,
    data: {
      reviewId: opts.reviewId,
      note: "Saved as a draft. Nothing has been sent — it shows in the review desk for a person to approve.",
    },
  };
}

// =====================================================================
// Search Console — read live from Google, read-only
// =====================================================================
//
// Modelled on the tools in mcp-gsc (MIT). Everything here reads: the
// Google connection holds only the webmasters.readonly scope, so this
// install cannot submit or delete a sitemap, and no tool pretends to.

const DAY_MS = 86_400_000;
const isoDaysAgo = (n: number) => new Date(Date.now() - n * DAY_MS).toISOString().slice(0, 10);
const clamp = (n: number | undefined, fallback: number, min: number, max: number) =>
  Math.min(Math.max(Math.trunc(n ?? fallback), min), max);

async function gscClient(
  clientId: number,
): Promise<
  | { error: string }
  | { client: { id: number; name: string }; siteUrl: string }
> {
  const client = await resolveClient(clientId);
  if (!client) return { error: `No client with id ${clientId}.` };
  if (!client.gscProperty) {
    return {
      error: `${client.name} has no Search Console property connected, so there is nothing to read. Connect one in the app first.`,
    };
  }
  return { client: { id: client.id, name: client.name }, siteUrl: client.gscProperty };
}

/**
 * Google's index record for one URL.
 *
 * What Google stored at its last crawl, not a live test: a fix made
 * yesterday does not show here until Google recrawls the page.
 */
export async function inspectUrl(opts: { clientId: number; url: string }): Promise<McpToolResult> {
  const g = await gscClient(opts.clientId);
  if ("error" in g) return { ok: false, error: g.error };

  const r = await inspectGscUrl({
    siteUrl: g.siteUrl,
    inspectionUrl: opts.url,
    clientIdScope: g.client.id,
  });
  if (r.error) return { ok: false, error: `Search Console could not inspect ${opts.url}: ${r.error}` };

  return {
    ok: true,
    data: {
      ...r,
      indexed: r.verdict === "PASS",
      canonicalMismatch: Boolean(
        r.googleCanonical && r.userCanonical && r.googleCanonical !== r.userCanonical,
      ),
      lastCrawled: r.lastCrawlTime
        ? freshness(new Date(r.lastCrawlTime))
        : "no successful crawl on record",
      provenance:
        "Google's URL Inspection API: the index record from Google's last crawl, not a live test of the page as it is now.",
    },
  };
}

/**
 * Inspect the pages Google shows most and sort them by what is wrong.
 *
 * One at a time. Google allows 600 inspections a minute and 2,000 a day
 * per property, so twenty in a row is well inside both, and running them
 * in parallel would save seconds at the cost of a quota error mid-audit.
 */
export async function checkIndexing(opts: { clientId: number; limit?: number }): Promise<McpToolResult> {
  const g = await gscClient(opts.clientId);
  if ("error" in g) return { ok: false, error: g.error };
  const n = clamp(opts.limit, 10, 1, 20);

  let pages: string[];
  try {
    const rows = await fetchGscPerformance({
      siteUrl: g.siteUrl,
      startDate: isoDaysAgo(30),
      endDate: isoDaysAgo(1),
      dimensions: ["page"],
      rowLimit: 1000,
      clientIdScope: g.client.id,
    });
    pages = topPagesByImpressions(rows, n);
  } catch (err) {
    return { ok: false, error: `Search Console performance query failed: ${(err as Error).message}` };
  }

  if (pages.length === 0) {
    return {
      ok: true,
      data: {
        client: g.client,
        audit: null,
        note: "No page had impressions in Search Console over the last 30 days, so there was nothing to inspect. That says nothing either way about whether pages are indexed.",
      },
    };
  }

  const results = [];
  for (const url of pages) {
    results.push(
      await inspectGscUrl({ siteUrl: g.siteUrl, inspectionUrl: url, clientIdScope: g.client.id }),
    );
  }

  return {
    ok: true,
    data: {
      client: g.client,
      selection: `The ${pages.length} pages with the most Search Console impressions over the last 30 days.`,
      audit: summariseInspections(results),
      quota: "Each page inspected counts against Google's limit of 2,000 URL inspections a day per property.",
      provenance: "Google's URL Inspection API, read live on this call: index records from Google's last crawl of each page.",
    },
  };
}

/**
 * Two back-to-back periods from Search Console, with the rows that moved
 * most. See gsc-insights.ts for why the windows end on the newest
 * finished day and why totals come from daily rows.
 */
export async function compareSearchPeriods(opts: {
  clientId: number;
  days?: number;
  dimension?: "query" | "page";
  limit?: number;
}): Promise<McpToolResult> {
  const g = await gscClient(opts.clientId);
  if ("error" in g) return { ok: false, error: g.error };
  const days = clamp(opts.days, 28, 1, 180);
  const dimension = opts.dimension === "page" ? "page" : "query";
  const limit = clamp(opts.limit, 10, 1, 50);
  const ROW_CAP = 5000;

  try {
    const lookback = 2 * days + 7;
    const dateRows = await fetchGscPerformance({
      siteUrl: g.siteUrl,
      startDate: isoDaysAgo(lookback),
      endDate: isoDaysAgo(0),
      dimensions: ["date"],
      rowLimit: 1000,
      dataState: "final",
      clientIdScope: g.client.id,
    });
    const windows = comparableWindows(
      dateRows.map((r) => r.keys[0]),
      days,
    );
    if (!windows) {
      return {
        ok: true,
        data: {
          client: g.client,
          note: `Search Console returned no finished days with impressions in the last ${lookback} days, so there is nothing to compare.`,
        },
      };
    }

    const rowsFor = (w: { start: string; end: string }) =>
      fetchGscPerformance({
        siteUrl: g.siteUrl,
        startDate: w.start,
        endDate: w.end,
        dimensions: [dimension],
        rowLimit: ROW_CAP,
        dataState: "final",
        clientIdScope: g.client.id,
      });
    const [current, previous] = await Promise.all([
      rowsFor(windows.current),
      rowsFor(windows.previous),
    ]);

    const notes = [
      `Both periods are ${days} days and end on ${windows.current.end}, the newest day Search Console had finished processing. Days still being counted are left out, because they read as a drop.`,
      dimension === "query"
        ? "Totals come from daily figures and include anonymised queries; query rows leave those out, so the rows will not add up to the totals."
        : "Totals are per site and page rows per URL, so the page rows will not add up exactly to the totals.",
    ];
    if (current.length === ROW_CAP || previous.length === ROW_CAP) {
      notes.push(
        `A period reached the ${ROW_CAP.toLocaleString()}-row limit, so a ${dimension} near the bottom can show as new or lost when it only fell outside the limit.`,
      );
    }

    return {
      ok: true,
      data: {
        client: g.client,
        dimension,
        current: windowTotals(dateRows, windows.current),
        previous: windowTotals(dateRows, windows.previous),
        ...comparePeriods(current, previous, limit),
        notes,
        provenance: "Google Search Console Search Analytics API, finished days only, read live on this call.",
      },
    };
  } catch (err) {
    return { ok: false, error: `Search Console query failed: ${(err as Error).message}` };
  }
}

/** Sitemaps submitted in Search Console, as Google last read them. */
export async function listSitemaps(opts: { clientId: number }): Promise<McpToolResult> {
  const g = await gscClient(opts.clientId);
  if ("error" in g) return { ok: false, error: g.error };
  try {
    const sitemaps = await listGscSitemaps({ siteUrl: g.siteUrl, clientIdScope: g.client.id });
    return {
      ok: true,
      data: {
        client: g.client,
        sitemaps,
        ...(sitemaps.length === 0
          ? { note: "No sitemaps are submitted for this property in Search Console." }
          : {}),
        provenance:
          "Search Console's sitemaps report. Google marks the API's per-sitemap indexed count as deprecated, so only submitted URLs are given — use check_indexing or inspect_url for what is indexed.",
      },
    };
  } catch (err) {
    return { ok: false, error: `Search Console sitemaps query failed: ${(err as Error).message}` };
  }
}

/** Google Keyword Planner ideas for a client (needs Google Ads connected). */
export async function getKeywordIdeas(opts: {
  clientId: number;
  limit?: number;
  refresh?: boolean;
}): Promise<McpToolResult> {
  const { getAdsStatus, discoverClientKeywords } = await import("../google-ads");
  if (!(await getAdsStatus()).ready) {
    return { ok: false, error: "Google Ads is not connected (Settings → Google)." };
  }
  try {
    const ideas = await discoverClientKeywords(opts.clientId, {
      refresh: opts.refresh,
      limit: Math.min(opts.limit ?? 30, 100),
    });
    return { ok: true, data: { ideas } };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

// =====================================================================
// Tasks and the review queue
//
// These exist so a coding assistant opened in a client's project folder
// can pick up a task, do the work there, and tick it off. Reading is open
// to a read-only token; changing a status is not.
// =====================================================================

const TASK_STATUSES = ["todo", "in_progress", "done", "skipped"] as const;
type TaskStatus = (typeof TASK_STATUSES)[number];

const isTaskStatus = (s: string): s is TaskStatus =>
  (TASK_STATUSES as readonly string[]).includes(s);

export async function listTasks(opts: {
  clientId: number;
  status?: string;
  limit?: number;
}): Promise<McpToolResult> {
  const client = await resolveClient(opts.clientId);
  if (!client) return { ok: false, error: `No client with id ${opts.clientId}.` };
  const limit = Math.max(1, Math.min(100, Math.floor(opts.limit ?? 30)));
  // An unknown status is refused rather than ignored: silently listing
  // everything would answer a question nobody asked.
  if (opts.status && !isTaskStatus(opts.status)) {
    return { ok: false, error: `status must be one of: ${TASK_STATUSES.join(", ")}.` };
  }
  const where = opts.status
    ? and(eq(tasks.clientId, client.id), eq(tasks.status, opts.status as TaskStatus))
    : eq(tasks.clientId, client.id);
  const rows = await db
    .select({
      id: tasks.id,
      title: tasks.title,
      priority: tasks.priority,
      status: tasks.status,
      toolPath: tasks.toolPath,
      dueDate: tasks.dueDate,
    })
    .from(tasks)
    .where(where)
    // high before medium before low, then oldest first
    .orderBy(
      sql`case ${tasks.priority} when 'high' then 0 when 'medium' then 1 else 2 end`,
      tasks.id,
    )
    .limit(limit);
  return {
    ok: true,
    data: {
      client: { id: client.id, name: client.name, localPath: client.localPath },
      tasks: rows,
      ...(rows.length === limit
        ? { note: `Showing the first ${limit}; pass a status or a higher limit to see others.` }
        : {}),
    },
  };
}

export async function getTask(taskId: number): Promise<McpToolResult> {
  const [task] = await db.select().from(tasks).where(eq(tasks.id, taskId)).limit(1);
  if (!task) return { ok: false, error: `No task with id ${taskId}.` };
  const client = await resolveClient(task.clientId);
  if (!client) {
    return { ok: false, error: `Task ${taskId} belongs to a client that no longer exists.` };
  }
  return {
    ok: true,
    data: {
      task: {
        id: task.id,
        title: task.title,
        description: task.description,
        whyItMatters: task.whyItMatters,
        priority: task.priority,
        status: task.status,
        toolPath: task.toolPath,
        dueDate: task.dueDate,
      },
      client: {
        id: client.id,
        name: client.name,
        url: client.url,
        techStack: client.techStack,
        localPath: client.localPath,
      },
      brief: buildTaskBrief({
        task,
        client: {
          name: client.name,
          url: client.url,
          techStack: client.techStack,
          localPath: client.localPath,
        },
      }),
    },
  };
}

export async function updateTask(opts: {
  taskId: number;
  status: string;
}): Promise<McpToolResult> {
  if (!isTaskStatus(opts.status)) {
    return { ok: false, error: `status must be one of: ${TASK_STATUSES.join(", ")}.` };
  }
  const [task] = await db.select().from(tasks).where(eq(tasks.id, opts.taskId)).limit(1);
  if (!task) return { ok: false, error: `No task with id ${opts.taskId}.` };
  // Same path as the Tasks page: activity log, and the next instance of
  // a recurring task. completedBy stays empty — an MCP call has no
  // signed-in user to credit.
  await applyTaskStatus(task, opts.status, null);
  return {
    ok: true,
    data: { id: task.id, title: task.title, from: task.status, to: opts.status },
  };
}

type QueueStatus = typeof publishQueue.$inferSelect.status;
type QueueKind = typeof publishQueue.$inferSelect.kind;
const QUEUE_STATUSES: QueueStatus[] = [
  "pending_review",
  "approved",
  "published",
  "skipped",
  "failed",
];
const QUEUE_KINDS: QueueKind[] = [
  "blog_draft",
  "gbp_post",
  "social_post",
  "internal_checklist",
];

export async function listPublishQueue(opts: {
  clientId: number;
  status?: string;
  kind?: string;
  limit?: number;
}): Promise<McpToolResult> {
  const client = await resolveClient(opts.clientId);
  if (!client) return { ok: false, error: `No client with id ${opts.clientId}.` };
  if (opts.status && !QUEUE_STATUSES.includes(opts.status as QueueStatus)) {
    return { ok: false, error: `status must be one of: ${QUEUE_STATUSES.join(", ")}.` };
  }
  if (opts.kind && !QUEUE_KINDS.includes(opts.kind as QueueKind)) {
    return { ok: false, error: `kind must be one of: ${QUEUE_KINDS.join(", ")}.` };
  }
  const limit = Math.max(1, Math.min(100, Math.floor(opts.limit ?? 20)));
  const conditions = [eq(publishQueue.clientId, client.id)];
  if (opts.status) conditions.push(eq(publishQueue.status, opts.status as QueueStatus));
  if (opts.kind) conditions.push(eq(publishQueue.kind, opts.kind as QueueKind));
  const rows = await db
    .select({
      id: publishQueue.id,
      kind: publishQueue.kind,
      status: publishQueue.status,
      title: publishQueue.title,
      generatedAt: publishQueue.generatedAt,
    })
    .from(publishQueue)
    .where(and(...conditions))
    .orderBy(desc(publishQueue.generatedAt))
    .limit(limit);
  return { ok: true, data: { client: { id: client.id, name: client.name }, items: rows } };
}

export async function getQueueItem(opts: {
  itemId: number;
  forAi?: boolean;
}): Promise<McpToolResult> {
  const [item] = await db
    .select()
    .from(publishQueue)
    .where(eq(publishQueue.id, opts.itemId))
    .limit(1);
  if (!item) return { ok: false, error: `No queue item with id ${opts.itemId}.` };
  const client = await resolveClient(item.clientId);
  const base = {
    id: item.id,
    kind: item.kind,
    status: item.status,
    title: item.title,
    client: client
      ? { id: client.id, name: client.name, localPath: client.localPath }
      : null,
  };
  if (item.kind === "blog_draft") {
    // The same file the queue's ".md" buttons download, so a draft can go
    // straight into an Astro / Next.js content folder.
    return {
      ok: true,
      data: {
        ...base,
        markdown: buildBlogMarkdown(
          {
            title: item.title,
            body: item.body,
            payload: item.payloadJson,
            date: item.generatedAt,
          },
          { forAi: opts.forAi === true },
        ),
      },
    };
  }
  return { ok: true, data: { ...base, body: item.body } };
}

/**
 * What this install has spent on AI, and on what.
 *
 * The web UI has had this at /settings/ai-usage; MCP had nothing, so
 * "how much have I spent this month?" asked through Claude had no tool
 * to answer it and the model would either decline or guess.
 *
 * Serves `getAiUsageSummary`, the same aggregation the page uses, so
 * the two cannot disagree — and so this does not inherit the 500-row
 * slice the page's headline numbers were computed from.
 */
export async function getAiUsage(opts: {
  windowDays?: number;
}): Promise<McpToolResult> {
  const windowDays = Math.min(Math.max(opts.windowDays ?? 30, 1), 365);
  const s = await getAiUsageSummary(windowDays);
  const usd = (micros: number) => Number((micros / 1_000_000).toFixed(6));
  const cap = await checkMonthlyCap();

  return {
    ok: true,
    data: {
      window: `last ${windowDays} days, from ${s.since.toISOString().slice(0, 10)}`,
      totals: {
        calls: s.calls,
        costUsd: usd(s.costMicros),
        tokensIn: s.tokensIn,
        tokensOut: s.tokensOut,
        // Stated rather than buried: a spend summary that counts only
        // successes reads healthier than the install actually is, and
        // a failing provider is the usual reason a feature looks dead.
        failedCalls: s.errorCalls,
      },
      today: { calls: s.todayCalls, costUsd: usd(s.todayCostMicros) },
      thisCalendarMonth: {
        costUsd: usd(s.monthCostMicros),
        capUsd: cap.capUsd,
        capReached: cap.capped,
      },
      byFeature: s.byFeature.map((b) => ({
        feature: b.key,
        calls: b.calls,
        costUsd: usd(b.costMicros),
        tokens: b.tokens,
      })),
      byProvider: s.byProvider.map((b) => ({
        provider: b.key,
        calls: b.calls,
        costUsd: usd(b.costMicros),
        tokens: b.tokens,
      })),
      byModel: s.byModel.map((b) => ({
        model: b.key,
        calls: b.calls,
        costUsd: usd(b.costMicros),
        tokens: b.tokens,
      })),
      byClient: s.byClient.map((b) => ({
        clientId: b.clientId,
        client: b.key,
        calls: b.calls,
        costUsd: usd(b.costMicros),
        tokens: b.tokens,
      })),
      daily: s.daily.map((d) => ({
        day: d.day,
        calls: d.calls,
        costUsd: usd(d.costMicros),
      })),
      note:
        "Costs are this install's own ledger, priced from ai-model-presets.ts at " +
        "the time of each call — not a figure read back from the provider's billing.",
    },
  };
}
