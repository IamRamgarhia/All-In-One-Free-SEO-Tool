"use server";

import { callAI } from "@/lib/ai-call";
import { capHtml, headingText } from "@/lib/html-text";
import { countActionLinks, detectFriction, detectIntent, openingText, timeToAnswer } from "@/lib/page-experience";
import { measureCwv } from "@/lib/local-cwv";
import { scanCwv } from "@/lib/pagespeed";
import { recordToolRun } from "@/lib/tool-findings";
import { clientIdFrom } from "@/lib/client-id-field";
import { type ToolFinding } from "@/db/schema";
import { guardedFetch } from "@/lib/url-guard";
import { guardAction } from "@/lib/action-guard";

export type SxoAudit = {
  url: string;
  /** Null without an AI to work it out. */
  primaryPersona: string | null;
  intent: "informational" | "commercial" | "transactional" | "navigational";
  pagePromise: { ok: boolean; note: string };
  /** Score is null when the question does not fit the page. */
  timeToAnswer: { score: number | null; note: string };
  nextStep: { ok: boolean; note: string };
  friction: { score: number; items: string[] };
  /** score is null when nothing could measure it. */
  cwv: { score: number | null; lcpMs: number | null; cls: number | null };
  /** Composite 0-100. */
  sxoScore: number;
  recommendations: string[];
  /** Persisted run id — caller uses it to render the FindingsChecklist. */
  runId?: number;
  /** Persisted findings (one row per actionable check). */
  findings?: ToolFinding[];
};

export type SxoState =
  | { ok: true; audit: SxoAudit }
  | { ok: false; error: string }
  | null;

/**
 * Build the raw checklist of findings from the SXO signals computed
 * above. Each check produces ONE finding (pass or fail). Passing
 * checks are kept (with severity="pass") so the user sees a green
 * row for what's already working — important for trust after re-checks.
 */
type RawFinding = {
  signature: string;
  title: string;
  category: string;
  severity: "critical" | "high" | "medium" | "low" | "pass";
  details: string;
};

const USER_AGENT =
  "Mozilla/5.0 (compatible; SeoToolBot/0.1; +https://localhost)";

async function fetchHtml(url: string): Promise<string | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 12_000);
  try {
    const res = await guardedFetch(url, {
      headers: { "user-agent": USER_AGENT, accept: "text/html" },
      signal: ctrl.signal,
      redirect: "follow",
    });
    if (!res.ok) return null;
    return capHtml(await res.text());
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

export async function runSxoAudit(
  _prev: SxoState,
  formData: FormData,
): Promise<SxoState> {
  await guardAction("edit", formData.get("clientId"));
  const urlRaw = String(formData.get("url") ?? "").trim();
  if (!urlRaw) return { ok: false, error: "URL required." };
  let url: string;
  try {
    url = new URL(/^https?:\/\//i.test(urlRaw) ? urlRaw : `https://${urlRaw}`)
      .toString();
  } catch {
    return { ok: false, error: "Invalid URL." };
  }
  // Which client this is about, if the tool was opened from a client's
  // rail. Without it the findings below save and are then invisible to
  // the agent and the ranked list — see tool-findings.ts.
  const clientId = clientIdFrom(formData);
  const html = await fetchHtml(url);
  if (!html) return { ok: false, error: `Couldn't fetch ${url}` };

  const intent = detectIntent(url, html);

  // Page promise: the heading, and something under it that explains it.
  const h1Text = headingText(html);
  const opening = openingText(html);
  const pagePromise = {
    ok: !!h1Text && opening.length > 0,
    note: !h1Text
      ? "No main heading (H1), so nothing states what the page is about."
      : opening
        ? `Heading: "${h1Text.slice(0, 80)}", followed by an introduction.`
        : `Heading: "${h1Text.slice(0, 80)}". Little or no text follows it.`,
  };

  const answer = timeToAnswer(html, url, intent);

  // Next step
  const ctaCount = countActionLinks(html);
  const nextStep = {
    ok: ctaCount >= 1,
    note: ctaCount > 0
      ? `${ctaCount} button${ctaCount === 1 ? "" : "s"} or link${ctaCount === 1 ? "" : "s"} offer${ctaCount === 1 ? "s" : ""} a next step.`
      : "No button or link that clearly offers a next step.",
  };

  // Friction
  const frictionItems = detectFriction(html);
  const frictionScore = Math.max(0, 100 - frictionItems.length * 15);

  // PageSpeed first, then our own browser. If neither can measure it, it
  // stays null: this used to start at 50 and report that as the result.
  let cwvScore: number | null = null;
  let lcpMs: number | null = null;
  let cls: number | null = null;
  try {
    const cwv = await scanCwv({ url });
    if (cwv.ok) {
      cwvScore = cwv.performance;
      lcpMs = cwv.lcpMs;
      cls = cwv.cls !== null ? cwv.cls / 100 : null;
    }
  } catch {
    // measured locally below
  }
  if (cwvScore === null) {
    const local = await measureCwv(url).catch(() => null);
    if (local?.ok) {
      cwvScore = local.performanceScore;
      lcpMs = local.lcpMs;
      cls = local.cls;
    }
  }

  // AI step — derive primary persona + recommendations
  const aiPrompt = `Page: ${url}
Intent: ${intent}
H1: ${h1Text}
Text under the heading: ${opening.slice(0, 300) || "none"}
Time to answer: ${answer.note}
CTA buttons: ${ctaCount}
Friction items: ${frictionItems.join("; ") || "none"}
Speed score: ${cwvScore === null ? "not measured" : `${cwvScore}/100`}

Output a JSON object with: { "primaryPersona": "<one phrase>", "recommendations": ["<specific fix>", ...] }. 3-5 recommendations, each <120 chars. Prioritize SXO (search experience optimization) actions: opening clarity, removing friction, sharpening next step, satisfying intent.`;

  let primaryPersona: string | null = null;
  // Only what this page needs. The same three lines used to appear on
  // every page, including ones that already did all three.
  let recommendations: string[] = [
    ...(pagePromise.ok
      ? []
      : [
          h1Text
            ? "Add a sentence or two under the main heading saying what the page offers."
            : "Add one main heading (H1) that says what the page is about.",
        ]),
    ...(answer.score !== null && answer.score < 70
      ? ["Answer the reader's question in the first sentence, then explain."]
      : []),
    ...(nextStep.ok ? [] : ["Add a clear button or link for what the visitor should do next."]),
    ...frictionItems,
    ...(cwvScore !== null && cwvScore < 80 ? ["Speed up the page: run the page speed tool for the causes."] : []),
  ];
  const aiText = await callAI({
    system:
      "You are an SXO (Search Experience Optimization) consultant. Return only JSON.",
    user: aiPrompt,
    maxTokens: 600,
    temperature: 0.3,
    feature: "general",
  });
  if (aiText) {
    const m = aiText.match(/\{[\s\S]*\}/);
    if (m) {
      try {
        const j = JSON.parse(m[0]) as {
          primaryPersona?: string;
          recommendations?: string[];
        };
        if (j.primaryPersona) primaryPersona = j.primaryPersona;
        if (Array.isArray(j.recommendations) && j.recommendations.length > 0) {
          recommendations = j.recommendations
            .map((r) => String(r).slice(0, 200))
            .slice(0, 6);
        }
      } catch {
        // ignore
      }
    }
  }

  // SXO composite
  const parts = [
    pagePromise.ok ? 100 : 30,
    ...(answer.score === null ? [] : [answer.score]),
    nextStep.ok ? 100 : 20,
    frictionScore,
    ...(cwvScore === null ? [] : [cwvScore]),
  ];
  const sxoScore = Math.round(parts.reduce((a, b) => a + b, 0) / parts.length);

  const audit: SxoAudit = {
    url,
    primaryPersona,
    intent,
    pagePromise,
    timeToAnswer: answer,
    nextStep,
    friction: { score: frictionScore, items: frictionItems },
    cwv: { score: cwvScore, lcpMs, cls },
    sxoScore,
    recommendations,
  };

  // Build per-finding rows. Each signature is stable across runs so
  // re-checks can match findings back to prior status (resolved/ignored).
  const raw: RawFinding[] = [
    {
      signature: "sxo.page_promise",
      title: pagePromise.ok
        ? "Page promise is clear"
        : h1Text
          ? "Little under the heading says what the page offers"
          : "Page promise is unclear — no H1",
      category: "Page promise",
      severity: pagePromise.ok ? "pass" : h1Text ? "low" : "medium",
      details: pagePromise.note,
    },
    ...(answer.score === null
      ? []
      : [
          {
            signature: "sxo.time_to_answer",
            title:
              answer.score >= 70
                ? "The page answers early"
                : "The page explains before it answers",
            category: "Time-to-answer",
            severity: (answer.score >= 70 ? "pass" : "medium") as RawFinding["severity"],
            details: answer.note,
          },
        ]),
    {
      signature: "sxo.next_step",
      title: nextStep.ok
        ? "Clear next step on the page"
        : "No clear next step — dead-end risk",
      category: "Next step",
      severity: nextStep.ok ? "pass" : "high",
      details: nextStep.note,
    },
    ...frictionItems.map((item): RawFinding => ({
      signature: `sxo.friction.${item.slice(0, 32).replace(/\W+/g, "_").toLowerCase()}`,
      title: item,
      category: "Friction",
      severity: "low",
      details: "Found in the page's code. Whether it covers the screen needs a look in a browser.",
    })),
    ...(cwvScore === null
      ? []
      : [
          {
            signature: "sxo.cwv",
            title:
              cwvScore >= 80
                ? "Core Web Vitals look healthy"
                : cwvScore >= 50
                  ? "Core Web Vitals need attention"
                  : "Poor Core Web Vitals — speed is hurting rankings",
            category: "Core Web Vitals",
            severity: (cwvScore >= 80 ? "pass" : cwvScore >= 50 ? "medium" : "high") as RawFinding["severity"],
            details:
              `Speed score ${cwvScore}/100` +
              (lcpMs !== null ? ` · LCP ${(lcpMs / 1000).toFixed(1)}s` : "") +
              (cls !== null ? ` · CLS ${cls.toFixed(2)}` : ""),
          },
        ]),
  ];

  // Ask the AI for plain-English fix steps + optional copy-paste snippet
  // for each non-passing finding. One batched call to keep cost low.
  // Failing AI = fall back to recommendations.
  const fixMap = await generateFixSteps(
    url,
    raw.filter((f) => f.severity !== "pass"),
  );

  const recorded = await recordToolRun({
    toolId: "sxo",
    label: `${url} · SXO ${sxoScore}/100`,
    clientId,
    input: { url, clientId },
    result: { ok: true, audit },
    findings: raw.map((f) => ({
      signature: f.signature,
      title: f.title,
      category: f.category,
      severity: f.severity,
      details: f.details,
      fixSteps: f.severity === "pass" ? null : fixMap[f.signature]?.steps ?? null,
      codeSnippet:
        f.severity === "pass" ? null : fixMap[f.signature]?.code ?? null,
    })),
  });
  const runId = recorded.runId;
  const savedFindings: ToolFinding[] = recorded.findings;

  return {
    ok: true,
    audit: {
      ...audit,
      runId: runId ?? undefined,
      findings: savedFindings,
    },
  };
}

/**
 * Ask the AI for plain-English fix steps + optional copy-paste snippet
 * for each finding. Returns a signature→{steps, code} map. Best-effort —
 * if the AI fails, the findings still render without guidance and the
 * user can mark them done manually.
 */
async function generateFixSteps(
  url: string,
  failingFindings: RawFinding[],
): Promise<Record<string, { steps: string; code: string | null }>> {
  if (failingFindings.length === 0) return {};
  const prompt = `Page: ${url}
For each finding below, write a "How to fix" section with 2-4 numbered plain-English steps. When a copy-paste HTML/JSON-LD/robots.txt/CSS snippet would help, include it.

Return JSON with this shape:
{
  "fixes": [
    { "signature": "<sig>", "steps": "1. …\\n2. …", "code": "<snippet or empty>" }
  ]
}

Findings:
${failingFindings
  .map(
    (f, i) =>
      `${i + 1}. [${f.signature}] ${f.title}\n   Details: ${f.details}`,
  )
  .join("\n")}`;

  const aiText = await callAI({
    system:
      "You are an SXO consultant. Output JSON only — no preamble, no markdown fences.",
    user: prompt,
    maxTokens: 1500,
    temperature: 0.3,
    feature: "general",
  });
  if (!aiText) return {};
  const out: Record<string, { steps: string; code: string | null }> = {};
  try {
    const cleaned = aiText.replace(/```(?:json)?/g, "").trim();
    const m = cleaned.match(/\{[\s\S]*\}/);
    if (!m) return {};
    const parsed = JSON.parse(m[0]) as {
      fixes?: { signature?: string; steps?: string; code?: string }[];
    };
    for (const fix of parsed.fixes ?? []) {
      if (!fix.signature) continue;
      out[fix.signature] = {
        steps: (fix.steps ?? "").slice(0, 2000),
        code: fix.code && fix.code.trim().length > 0 ? fix.code.slice(0, 2000) : null,
      };
    }
  } catch {
    // ignore
  }
  return out;
}
