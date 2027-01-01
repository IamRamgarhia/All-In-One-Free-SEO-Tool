/**
 * Which audit findings become "Fix today" quick wins.
 *
 * The file has always said quick wins are "high impact (medium/high/
 * critical severity)", and every task it makes is high priority and
 * described as high impact. The filter let low findings through anyway:
 * on a real install, long meta descriptions and missing Open Graph tags —
 * both low — were eligible.
 */

import { describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { audits, auditIssues, clients, taskChatEvents, tasks } from "@/db/schema";
import { applyQuickWins, rankQuickWins } from "./quick-wins";

const issue = (type: string, severity: string) => ({ type, severity, message: "", url: "https://x.example/" });

describe("choosing quick wins", () => {
  it("leaves out low-severity findings", () => {
    const picked = rankQuickWins([
      issue("long_meta_description", "low"),
      issue("missing_og_tags", "low"),
      issue("missing_canonical", "medium"),
    ]);
    expect(picked.map((p) => p.type)).toEqual(["missing_canonical"]);
  });

  it("puts the most severe first", () => {
    const picked = rankQuickWins([
      issue("missing_schema", "medium"),
      issue("missing_title", "critical"),
      issue("missing_h1", "high"),
    ]);
    expect(picked.map((p) => p.severity)).toEqual(["critical", "high", "medium"]);
  });

  it("ignores findings that are not quick-win types, whatever their severity", () => {
    expect(rankQuickWins([issue("slow_lcp", "critical")])).toEqual([]);
  });

  it("does not guess at a severity it does not recognise", () => {
    // Unknown used to score as low and still qualify.
    expect(rankQuickWins([issue("missing_title", "unknown")])).toEqual([]);
  });
});

describe("regenerating quick wins", () => {
  function seed(paths: string[]) {
    const url = "https://x.example";
    const { id: clientId } = db.insert(clients).values({ name: "Example", url }).returning().get();
    const { id: auditId } = db.insert(audits).values({
      clientId, status: "completed", completedAt: new Date(),
    }).returning().get();
    db.insert(auditIssues).values(paths.map((path) => ({
      auditId, type: "missing_title", severity: "high" as const, message: "", url: url + path,
    }))).run();
    const rows = () => db.select().from(tasks).where(eq(tasks.clientId, clientId)).orderBy(tasks.id).all();
    return { clientId, auditId, rows };
  }

  it("keeps IDs, edited text and work in progress when the same findings return", async () => {
    const { clientId, rows } = seed(["/a", "/b", "/c"]);
    expect(await applyQuickWins({ clientId })).toEqual({ created: 3 });
    const [edited, legacy] = rows();
    db.update(tasks).set({ title: "My title", description: "My notes", actualMinutes: 12 })
      .where(eq(tasks.id, edited.id)).run();
    db.update(tasks).set({ sourceRef: "quick-wins-2025-01-01", status: "in_progress" })
      .where(eq(tasks.id, legacy.id)).run();
    const before = rows();
    expect(await applyQuickWins({ clientId })).toEqual({ created: 0 });
    expect(rows()).toEqual(before);
  });

  it("retires only stale findings and adds only new type and URL pairs", async () => {
    const { clientId, auditId, rows } = seed(["/a", "/b"]);
    await applyQuickWins({ clientId });
    const [kept, stale] = rows();
    db.update(auditIssues).set({ type: "missing_h1" }).where(and(eq(auditIssues.auditId, auditId), eq(auditIssues.url, stale.description!))).run();
    expect(await applyQuickWins({ clientId })).toEqual({ created: 1 });
    expect(rows()).toEqual([kept, expect.objectContaining({ title: "Add an H1 heading to /b" })]);

    // No audit history is not evidence that the site is clean.
    const before = rows();
    db.delete(audits).where(eq(audits.id, auditId)).run();
    expect(await applyQuickWins({ clientId })).toEqual({ created: 0 });
    expect(rows()).toEqual(before);
  });

  it("removes obsolete untouched tasks even on a clean audit, but not edits or chat history", async () => {
    const { clientId, auditId, rows } = seed(["/a", "/b", "/c"]);
    await applyQuickWins({ clientId });
    const [edited, discussed] = rows();
    db.update(tasks).set({ priority: "low" }).where(eq(tasks.id, edited.id)).run();
    db.insert(taskChatEvents).values({ taskId: discussed.id, kind: "user", data: { text: "Keep" } }).run();
    db.update(auditIssues).set({ status: "resolved" }).where(eq(auditIssues.auditId, auditId)).run();
    expect(await applyQuickWins({ clientId })).toEqual({ created: 0 });
    expect(rows()).toEqual([{ ...edited, priority: "low" }, discussed]);
  });
});
