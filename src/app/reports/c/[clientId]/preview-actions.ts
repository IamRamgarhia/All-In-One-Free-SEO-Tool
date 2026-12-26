"use server";

import { eq, desc, and } from "drizzle-orm";
import { db } from "@/db/client";
import { audits, auditIssues, clients, tasks } from "@/db/schema";
import { generateExecSummary, staleAuditDate, type ExecSummaryDataPoint } from "@/lib/ai-summary";
import { groupIssues } from "@/lib/report-generator";
import {
  getGa4OrganicTraffic,
  getGscQuickWins,
  getGscTopQueries,
  type Ga4DailyTraffic,
  type GscKeyword,
} from "@/lib/google-data";
import { isOpenTask } from "@/lib/task-status";
import { comparePeriodHalves } from "@/lib/period-compare";
import { guardAction } from "@/lib/action-guard";

const severityRank = (s: string) =>
  ({ critical: 4, high: 3, medium: 2, low: 1 })[s] ?? 0;

export type ExecPreviewResult =
  | {
      ok: true;
      summary: string;
      /**
       * Deterministic citations for the summary. Render them next to the
       * preview so the user can verify each claim before sending the
       * report. Same data points appear in the PDF.
       */
      dataPoints: ExecSummaryDataPoint[];
      /** "ai" if a real model produced the prose; "template" if fallback. */
      source: "ai" | "template";
    }
  | { ok: false; error: string };

/**
 * Pulls the same signals the PDF generator uses, then runs the AI
 * exec-summary helper. Used by the report-preview page so users can
 * read + give feedback on the summary before sending the report.
 */
export async function previewExecSummary(
  clientId: number,
): Promise<ExecPreviewResult> {
  await guardAction("read", clientId);
  if (!Number.isFinite(clientId) || clientId <= 0)
    return { ok: false, error: "Invalid client" };

  const [client] = await db
    .select()
    .from(clients)
    .where(eq(clients.id, clientId))
    .limit(1);
  if (!client) return { ok: false, error: "Client not found" };

  const completedAudits = await db
    .select()
    .from(audits)
    .where(and(eq(audits.clientId, clientId), eq(audits.status, "completed"), eq(audits.kind, "crawler")))
    .orderBy(desc(audits.completedAt));
  const latest = completedAudits[0] ?? null;
  const staleDate = staleAuditDate(latest?.completedAt);
  const previous = staleDate ? null : (completedAudits[1] ?? null);

  const allIssues = latest
    ? await db
        .select()
        .from(auditIssues)
        .where(eq(auditIssues.auditId, latest.id))
    : [];

  const allTasks = await db
    .select()
    .from(tasks)
    .where(eq(tasks.clientId, clientId));

  // Same 30 days as the PDF this previews.
  const periodCutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const doneTasks = allTasks.filter(
    (t) => t.status === "done" && t.updatedAt >= periodCutoff,
  );
  const openTasks = allTasks.filter((t) => isOpenTask(t.status));

  const topIssues = groupIssues(allIssues)
    .sort((a, b) => severityRank(b.severity) - severityRank(a.severity))
    .slice(0, 5)
    .map((i) => ({ type: i.type, severity: i.severity, message: i.message }));

  const [gscTop, gscQuickWins, ga4Daily]: [
    GscKeyword[],
    GscKeyword[],
    Ga4DailyTraffic[],
  ] = await Promise.all([
    client.gscProperty
      ? getGscTopQueries({ siteUrl: client.gscProperty, days: 28, limit: 10 })
      : Promise.resolve([]),
    client.gscProperty
      ? getGscQuickWins({
          siteUrl: client.gscProperty,
          days: 28,
          limit: 8,
          minImpressions: 50,
        })
      : Promise.resolve([]),
    client.ga4PropertyId
      ? getGa4OrganicTraffic({ propertyId: client.ga4PropertyId, days: 28 })
      : Promise.resolve([]),
  ]);

  const totalSessions = ga4Daily.reduce((s, r) => s + r.sessions, 0);
  // Must match report-generator.ts exactly — this is the preview of
  // that PDF, and the two computed it separately. See period-compare.ts.
  const sessionsPeriod = comparePeriodHalves(
    ga4Daily,
    (r) => r.date,
    (r) => r.sessions,
  );
  const sessionsDeltaPct = sessionsPeriod.deltaPct;

  const summary = await generateExecSummary({
    clientId: client.id,
    clientName: client.name,
    clientUrl: client.url,
    score: latest?.score ?? null,
    prevScore: previous?.score ?? null,
    staleAuditDate: staleDate,
    totalTasks: doneTasks.length + openTasks.length,
    doneTasks: doneTasks.length,
    openTasks: openTasks.length,
    topIssues,
    techStack: client.techStack ?? null,
    niche: client.niche ?? null,
    organicSessions: ga4Daily.length > 0 ? totalSessions : null,
    organicSessionsDeltaPct: sessionsDeltaPct,
    topQueries: gscTop.slice(0, 5).map((q) => ({
      query: q.query,
      clicks: q.clicks,
      position: q.position,
    })),
    quickWinsCount: gscQuickWins.length,
  });

  return {
    ok: true,
    summary: summary.prose,
    dataPoints: summary.dataPoints,
    source: summary.source,
  };
}
