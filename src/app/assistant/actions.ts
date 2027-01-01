"use server";

import { desc, eq, ne, count, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { selectedModelFor } from "@/lib/selected-model";
import {
  audits,
  auditIssues,
  clients,
  keywordRankings,
  keywords,
  pageChanges,
  monitoredPages,
  tasks,
} from "@/db/schema";
import { OPEN_TASK_STATUSES } from "@/lib/task-status";
import { guardAction } from "@/lib/action-guard";

export type ChatMessage = {
  role: "user" | "assistant";
  content: string;
};

export type ChatResult =
  | { ok: true; reply: string; provider: string }
  | { ok: false; error: string };

const SYSTEM_PROMPT = `You are an SEO assistant embedded in the user's local SEO tool.
You have read access to a snapshot of their data (provided in <context>).

Style:
- Plain language. Direct. Short paragraphs. Use bullets where helpful.
- When you reference a fact, ground it in the data — name the client, the score, the keyword, etc.
- If the user asks about something you don't have data for, say so plainly.
- Never invent numbers. If a metric isn't in the context, say "I don't have that data — try connecting GSC or running an audit first."
- For SEO advice, prefer Google's confirmed guidance over folklore. Skip "keyword density" and similar myths.
- Don't pad. 4 short sentences usually beats a wall of text.`;

async function loadContext(): Promise<string> {
  const lines: string[] = [];

  // Clients overview
  const clientList = await db
    .select({
      id: clients.id,
      name: clients.name,
      url: clients.url,
      niche: clients.niche,
      techStack: clients.techStack,
    })
    .from(clients)
    .limit(20);
  if (clientList.length === 0) {
    lines.push("No clients added yet.");
  } else {
    lines.push(`# Clients (${clientList.length})`);
    for (const c of clientList) {
      lines.push(
        `- ${c.name} · ${c.url} · niche=${c.niche ?? "—"} · stack=[${(c.techStack ?? []).join(", ")}]`,
      );
    }
  }

  // Recent audits
  const recentAudits = await db
    .select({
      id: audits.id,
      clientName: clients.name,
      score: audits.score,
      issuesCount: audits.issuesCount,
      status: audits.status,
      completedAt: audits.completedAt,
    })
    .from(audits)
    .leftJoin(clients, eq(audits.clientId, clients.id))
    .orderBy(desc(audits.createdAt))
    .limit(8);
  if (recentAudits.length > 0) {
    lines.push(`\n# Recent audits`);
    for (const a of recentAudits) {
      lines.push(
        `- audit#${a.id} · ${a.clientName ?? "—"} · score=${a.score ?? "—"} · ${a.issuesCount} issues · ${a.status} · ${a.completedAt?.toLocaleDateString() ?? "—"}`,
      );
    }
  }

  // Top issues from latest audits per client
  const topIssues = await db
    .select({
      type: auditIssues.type,
      severity: auditIssues.severity,
      message: auditIssues.message,
      url: auditIssues.url,
    })
    .from(auditIssues)
    .where(ne(auditIssues.status, "resolved"))
    .orderBy(desc(auditIssues.createdAt))
    .limit(15);
  if (topIssues.length > 0) {
    lines.push(`\n# Recent open issues (from audits)`);
    for (const i of topIssues) {
      lines.push(`- [${i.severity}] ${i.type}: ${i.message.slice(0, 120)}`);
    }
  }

  // Open tasks summary
  const [{ value: openTaskCount }] = await db
    .select({ value: count() })
    .from(tasks)
    .where(inArray(tasks.status, OPEN_TASK_STATUSES));
  const topOpenTasks = await db
    .select({
      title: tasks.title,
      priority: tasks.priority,
      dueDate: tasks.dueDate,
      clientName: clients.name,
    })
    .from(tasks)
    .leftJoin(clients, eq(tasks.clientId, clients.id))
    .where(inArray(tasks.status, OPEN_TASK_STATUSES))
    .orderBy(desc(tasks.createdAt))
    .limit(10);
  if (openTaskCount > 0) {
    lines.push(`\n# Open tasks (${openTaskCount} total, top 10)`);
    for (const t of topOpenTasks) {
      lines.push(
        `- [${t.priority}] ${t.title} · ${t.clientName ?? "—"}${t.dueDate ? ` · due ${t.dueDate.toLocaleDateString()}` : ""}`,
      );
    }
  }

  // Tracked keywords with latest position
  const allKw = await db
    .select({
      id: keywords.id,
      query: keywords.query,
      country: keywords.country,
      clientName: clients.name,
    })
    .from(keywords)
    .leftJoin(clients, eq(keywords.clientId, clients.id))
    .limit(30);
  const allRankings = await db
    .select({
      keywordId: keywordRankings.keywordId,
      position: keywordRankings.position,
      checkedAt: keywordRankings.checkedAt,
    })
    .from(keywordRankings)
    .orderBy(keywordRankings.checkedAt);
  const latestPos = new Map<number, number | null>();
  for (const r of allRankings) latestPos.set(r.keywordId, r.position);
  if (allKw.length > 0) {
    lines.push(`\n# Tracked keywords (${allKw.length})`);
    for (const k of allKw.slice(0, 20)) {
      const pos = latestPos.get(k.id);
      lines.push(
        `- "${k.query}" · ${k.country} · ${k.clientName ?? "—"} · latest pos=${pos ?? "—"}`,
      );
    }
  }

  // Recent page changes
  const recentChanges = await db
    .select({
      field: pageChanges.field,
      oldValue: pageChanges.oldValue,
      newValue: pageChanges.newValue,
      detectedAt: pageChanges.detectedAt,
      url: monitoredPages.url,
      clientName: clients.name,
    })
    .from(pageChanges)
    .leftJoin(
      monitoredPages,
      eq(pageChanges.monitoredPageId, monitoredPages.id),
    )
    .leftJoin(clients, eq(monitoredPages.clientId, clients.id))
    .orderBy(desc(pageChanges.detectedAt))
    .limit(8);
  if (recentChanges.length > 0) {
    lines.push(`\n# Recent page changes`);
    for (const c of recentChanges) {
      if (c.field === "content") continue;
      lines.push(
        `- ${c.field} on ${c.url}: "${(c.oldValue ?? "—").slice(0, 50)}" → "${(c.newValue ?? "—").slice(0, 50)}"`,
      );
    }
  }

  return lines.join("\n");
}

const MAX_CONTEXT_CHARS = 8_000;

function buildSystem(context: string): string {
  return `${SYSTEM_PROMPT}\n\n<context>\n${context.slice(0, MAX_CONTEXT_CHARS)}\n</context>`;
}

async function callOllama(
  baseUrl: string,
  chosen: string,
  context: string,
  history: ChatMessage[],
): Promise<string | null> {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), 60_000);
  try {
    const models = new Set([chosen, "llama3.2", "llama3.1", "mistral", "phi3"]);
    for (const model of models) {
      try {
        const res = await fetch(`${baseUrl}/api/chat`, {
          method: "POST",
          signal: c.signal,
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            model,
            stream: false,
            messages: [
              {
                role: "system",
                content: buildSystem(context),
              },
              ...history.map((m) => ({
                role: m.role,
                content: m.content,
              })),
            ],
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            message?: { content?: string };
          };
          const text = data.message?.content?.trim();
          if (text && text.length > 0) return text;
        }
      } catch {
        /* try next model */
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/**
 * The conversation as one text, without its oldest messages when it is too
 * long: callAIResult cuts a long prompt at the end, where the question is.
 */
function transcript(history: ChatMessage[]): string {
  const MAX_CHARS = 40_000;
  const lines: string[] = [];
  let length = 0;
  for (const m of history.toReversed()) {
    const line = `${m.role === "user" ? "User" : "Assistant"}: ${m.content}`;
    length += line.length;
    if (lines.length > 0 && length > MAX_CHARS) break;
    lines.unshift(line);
  }
  return lines.join("\n\n");
}

export async function chat(history: ChatMessage[]): Promise<ChatResult> {
  await guardAction("edit");
  if (history.length === 0 || history[history.length - 1].role !== "user") {
    return { ok: false, error: "No user message to respond to." };
  }

  const context = await loadContext();
  const { getCallableProvider, getOllamaUrl } = await import("@/lib/api-keys");

  const active = await getCallableProvider();
  if (!active) {
    return {
      ok: false,
      error:
        "No AI is connected yet. Open Settings → AI connection and connect your Claude app, or add a free Gemini or Groq key.",
    };
  }

  try {
    if (active === "ollama") {
      const url = await getOllamaUrl();
      const model = await selectedModelFor(active);
      const r = await callOllama(url, model, context, history);
      if (r) return { ok: true, reply: r, provider: "Ollama (local)" };
    } else {
      // The shared path: it sends the chosen model, keeps to the monthly
      // cap, records the cost, and says why a call failed.
      const { callAIResult } = await import("@/lib/ai-call");
      const { PROVIDER_LABEL } = await import("@/lib/ai-model-presets");
      const r = await callAIResult({
        system: buildSystem(context),
        user: transcript(history),
        maxTokens: 800,
        temperature: 0.3,
        timeoutMs: 30_000,
        ignoreCreditSaver: true,
      });
      return r.ok
        ? { ok: true, reply: r.text, provider: PROVIDER_LABEL[active] }
        : { ok: false, error: r.failure.message };
    }
  } catch {
    /* fall through */
  }

  return {
    ok: false,
    error: `Active provider "${active}" didn't respond. Check the key in Settings or pick a different provider as active.`,
  };
}
