/**
 * Found by reading two real client reports: a client was told their pages
 * could not be indexed when it was the privacy page, problems fixed a month
 * ago were still listed, and one site was crawled five times in a row.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { audits, clients, toolFindings, toolRuns } from "@/db/schema";
import { clientsWithStaleAudits } from "./daily-agent";
import { summaryIssues } from "./report-generator";
import { isClientFacingTask } from "./task-status";
import { openToolFindings } from "./tool-findings";
import { scanWordPressHack } from "./wp-hack-scanner";

const made: number[] = [];
async function client(): Promise<number> {
  const [c] = await db.insert(clients).values({ name: "T", url: "https://example.com" }).returning();
  made.push(c.id);
  return c.id;
}

afterEach(async () => {
  vi.unstubAllGlobals();
  if (made.length === 0) return;
  await db.delete(toolFindings).where(inArray(toolFindings.clientId, made));
  await db.delete(toolRuns).where(inArray(toolRuns.clientId, made));
  await db.delete(audits).where(inArray(audits.clientId, made));
  await db.delete(clients).where(inArray(clients.id, made.splice(0)));
});

describe("what a client is told", () => {
  it("says how many pages an issue is on", () => {
    const issue = { type: "noindex_set", severity: "critical", message: "Page has noindex set" };
    const [top] = summaryIssues([{ ...issue, url: "/privacy" }, { ...issue, url: "/terms" }], 25);
    expect(top.message).toBe("Page has noindex set (2 pages of 25 checked: /privacy, /terms)");
  });

  it("does not recommend the freelancer's own calendar", () => {
    expect(isClientFacingTask({ status: "todo", source: "auto_calendar" })).toBe(false);
    expect(isClientFacingTask({ status: "todo", source: "agent" })).toBe(true);
    expect(isClientFacingTask({ status: "todo", source: null })).toBe(true);
    expect(isClientFacingTask({ status: "skipped", source: null })).toBe(false);
  });

  it("drops a finding once the same tool runs clean", async () => {
    const clientId = await client();
    const run = async () =>
      (await db.insert(toolRuns).values({ clientId, toolId: "headers", label: "x" }).returning())[0].id;
    const runId = await run();
    await db.insert(toolFindings).values({
      runId, clientId, toolId: "headers", signature: "headers.403", title: "The URL ends at 403", severity: "medium",
    });
    expect(await openToolFindings(clientId)).toHaveLength(1);
    await run();
    expect(await openToolFindings(clientId)).toEqual([]);
  });
});

describe("the daily re-audit", () => {
  it("takes a client once, and only when its newest crawl is old", async () => {
    const old = new Date(Date.now() - 20 * 86_400_000);
    const stale = await client();
    const fresh = await client();
    const crawl = (clientId: number, completedAt: Date) =>
      db.insert(audits).values({ clientId, status: "completed", kind: "crawler", completedAt });
    await crawl(stale, old);
    await crawl(stale, old);
    await crawl(stale, old);
    await crawl(fresh, old);
    await crawl(fresh, new Date());
    const ids = (await clientsWithStaleAudits()).map((c) => c.id);
    expect(ids.filter((id) => id === stale)).toHaveLength(1);
    expect(ids).not.toContain(fresh);
    expect(await db.select().from(audits).where(eq(audits.clientId, stale))).toHaveLength(3);
  });
});

describe("the hack scan", () => {
  /** A hundred different words starting with `stem`. */
  const words = (stem: string) =>
    Array.from({ length: 100 }, (_, i) => stem + String.fromCharCode(97 + (i % 26), 97 + Math.floor(i / 26))).join(" ");
  const cloaked = async (botStatus: number, botPage = `${words("page")} ${words("spam")}`) => {
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      const agent = new Headers(init.headers).get("user-agent") ?? "";
      if (/googlebot/i.test(agent)) return new Response(botPage, { status: botStatus });
      return new Response(`<script>${"x".repeat(100_000)}</script>${words("page")}`, { status: 200 });
    });
    const report = await scanWordPressHack("https://example.com");
    return report.iocs.some((i) => i.category === "cloaking");
  };

  it("does not call a firewall refusing a fake Googlebot cloaking", async () => {
    expect(await cloaked(403)).toBe(false);
    expect(await cloaked(200)).toBe(true);
  });

  it("does not call a lighter page with the same words cloaking", async () => {
    expect(await cloaked(200, words("page"))).toBe(false);
  });
});
