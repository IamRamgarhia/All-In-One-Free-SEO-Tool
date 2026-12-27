"use server";

import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { clients } from "@/db/schema";
import { scanCwv } from "@/lib/pagespeed";
import { auditEeat } from "@/lib/eeat-audit";
import { scoreAllPassages } from "@/lib/aio-passage-scorer";
import { parseHtmlToMarkdown } from "@/lib/main-content-extractor";
import { fetchCruxData } from "@/lib/crux";
import { recordToolRun } from "@/lib/tool-findings";
import { geoScoreFindings } from "@/lib/tool-finding-builders";
import { capHtml, isArticle, namesABusiness, schemaTypesOf } from "@/lib/html-text";
import { measureCwv } from "@/lib/local-cwv";
import { isEnglishPage } from "@/lib/page-experience";
import { guardedFetch } from "@/lib/url-guard";
import { guardAction } from "@/lib/action-guard";

/** Score is null when it could not be measured, and then it does not count. */
export type GeoDimension = { score: number | null; weight: number; note: string };

export type GeoScoreState =
  | {
      ok: true;
      url: string;
      composite: number;
      dimensions: {
        citability: GeoDimension;
        brandAuthority: GeoDimension;
        contentEeat: GeoDimension;
        technical: GeoDimension;
        schema: GeoDimension;
        platformTactics: GeoDimension;
      };
      summary: string;
    }
  | { ok: false; error: string }
  | null;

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

export async function runGeoScore(
  _prev: GeoScoreState,
  formData: FormData,
): Promise<GeoScoreState> {
  await guardAction("edit", formData.get("clientId"));
  const urlRaw = String(formData.get("url") ?? "").trim();
  const clientIdRaw = String(formData.get("clientId") ?? "").trim();
  if (!urlRaw) return { ok: false, error: "URL required." };
  let url: string;
  try {
    url = new URL(/^https?:\/\//i.test(urlRaw) ? urlRaw : `https://${urlRaw}`)
      .toString();
  } catch {
    return { ok: false, error: "Invalid URL." };
  }

  // 1. Citability — score passages from the page content
  const html = await fetchHtml(url);
  if (!html) return { ok: false, error: `Couldn't read ${url}. The site may be refusing automated visits.` };
  const types = schemaTypesOf(html);
  const article = isArticle(url, html, false) && new URL(url).pathname !== "/";
  let citability: GeoDimension = {
    score: null,
    weight: 25,
    note: "Not scored: this check can only read English.",
  };
  if (isEnglishPage(html)) {
    // The scorer reads markdown paragraphs. Handed raw HTML it stripped
    // the tags but kept everything between them, so inline scripts,
    // styles and JSON-LD were scored as prose — the /tools/aio-passage
    // page already extracted first; this one did not.
    const passages = scoreAllPassages(parseHtmlToMarkdown(html).markdown);
    if (passages.length > 0) {
      const avg = Math.round(
        passages.reduce((s, p) => s + p.score, 0) / passages.length,
      );
      const citeReady = passages.filter((p) => p.score >= 70).length;
      citability = {
        score: avg,
        weight: 25,
        note: `${passages.length} passages · ${citeReady} cite-ready (avg ${avg}/100)`,
      };
    } else {
      citability = {
        score: null,
        weight: 25,
        note: "Not scored: found no paragraphs. The page may build its text with JavaScript.",
      };
    }
  }

  // 2. Brand authority — check for sameAs + Wikipedia mention + Organization schema
  let brandAuthority: GeoDimension;
  {
    const hasOrg = namesABusiness(types);
    const sameAs = (html.match(/"sameAs"\s*:\s*\[([^\]]+)\]/i)?.[1] ?? "")
      .split(",")
      .filter((s) => /https?:\/\//.test(s)).length;
    const hasWiki = /wikipedia\.org\//i.test(html);
    let s = 20;
    if (hasOrg) s += 15;
    if (sameAs >= 4) s += 25;
    else if (sameAs >= 2) s += 15;
    if (hasWiki) s += 20;
    brandAuthority = {
      score: Math.min(100, s),
      weight: 20,
      note: `Business schema: ${hasOrg ? "✓" : "✗"} · sameAs links: ${sameAs} · Wikipedia link: ${hasWiki ? "✓" : "✗"}`,
    };
  }

  // 3. Content E-E-A-T
  let contentEeat: GeoDimension = { score: null, weight: 20, note: "Not measured this time." };
  try {
    const eeat = await auditEeat({ url });
    if (!eeat.error) {
      contentEeat = {
        score: eeat.score.total,
        weight: 20,
        note: `Experience ${eeat.score.experience}/25 · ${eeat.score.expertise === null ? "" : `Expertise ${eeat.score.expertise}/25 · `}Authority ${eeat.score.authority}/25 · Trust ${eeat.score.trust}/25`,
      };
    }
  } catch {
    // fallback
  }

  // 4. Technical foundation — Core Web Vitals from PSI
  let technical: GeoDimension = { score: null, weight: 15, note: "Speed couldn't be measured this time." };
  try {
    const cwv = await scanCwv({ url });
    if (cwv.ok && cwv.performance !== null) {
      technical = {
        score: cwv.performance,
        weight: 15,
        note: `PSI performance ${cwv.performance}/100 · LCP ${cwv.lcpMs ?? "?"}ms · CLS ${cwv.cls !== null ? (cwv.cls / 100).toFixed(3) : "?"}`,
      };
    }
  } catch {
    // fallback
  }

  if (technical.score === null) {
    const local = await measureCwv(url).catch(() => null);
    if (local?.ok) {
      technical = {
        score: local.performanceScore,
        weight: 15,
        note: `Measured here in a browser: ${local.performanceScore}/100 · LCP ${local.lcpMs ?? "?"}ms · CLS ${local.cls ?? "?"}`,
      };
    }
  }

  // 5. Schema completeness — Article and Person only where there is an article
  const rows: [label: string, points: number, has: boolean][] = [
    ...(article
      ? ([
          ["Article", 30, types.some((t) => /(?:Article|BlogPosting)$/.test(t))],
          ["Person", 30, types.includes("Person")],
        ] as [string, number, boolean][])
      : []),
    ["Business", 25, namesABusiness(types)],
    ["WebSite", 15, types.includes("WebSite")],
  ];
  const schema: GeoDimension = {
    score: Math.round(
      (rows.reduce((n, [, p, has]) => n + (has ? p : 0), 0) / rows.reduce((n, [, p]) => n + p, 0)) * 100,
    ),
    weight: 10,
    note: rows.map(([label, , has]) => `${label} ${has ? "✓" : "✗"}`).join(" · "),
  };

  // 6. Platform tactics — origin-level CrUX vs URL-level + INP
  let platformTactics: GeoDimension = {
    score: null,
    weight: 10,
    note: "Google has no real-visitor speed data for this page, or no key is set for it.",
  };
  try {
    const crux = await fetchCruxData({ url });
    if (crux.hasData && crux.metrics.inp) {
      const inp = crux.metrics.inp.p75;
      let s = 50;
      if (inp <= 200) s = 95;
      else if (inp <= 500) s = 60;
      else s = 30;
      platformTactics = {
        score: s,
        weight: 10,
        note: `Field INP p75 ${Math.round(inp)}ms (${s >= 80 ? "great" : s >= 50 ? "needs work" : "poor"})`,
      };
    }
  } catch {
    // fallback
  }

  // Composite (weighted average)
  const scored = [citability, brandAuthority, contentEeat, technical, schema, platformTactics].filter(
    (d): d is GeoDimension & { score: number } => d.score !== null,
  );
  const composite = Math.round(
    scored.reduce((n, d) => n + d.score * d.weight, 0) / scored.reduce((n, d) => n + d.weight, 0),
  );

  // What the score is about, not a promise: nobody can say from a page's
  // code whether an assistant will quote it.
  const skipped = 6 - scored.length;
  const summary =
    (composite >= 75
      ? "The page has most of what makes content easy for AI search to read and quote."
      : composite >= 50
        ? "The page has some of what helps AI search read and quote it. Start with the lowest score below."
        : "The page is missing much of what helps AI search read and quote it. Start with the lowest score below.") +
    (skipped > 0 ? ` ${skipped} of 6 parts couldn't be scored, so they don't count.` : "") +
    " Whether assistants actually mention you is a separate check: AI visibility.";

  let clientId: number | null = null;
  if (clientIdRaw) {
    const cid = Number(clientIdRaw);
    if (Number.isFinite(cid) && cid > 0) {
      const [c] = await db.select().from(clients).where(eq(clients.id, cid)).limit(1);
      if (c) clientId = cid;
    }
  }

  const result: GeoScoreState = {
    ok: true,
    url,
    composite,
    dimensions: { citability, brandAuthority, contentEeat, technical, schema, platformTactics },
    summary,
  };
  await recordToolRun({
    toolId: "geo-score",
    label: `${url} · ${composite}/100`,
    input: { url, clientId },
    result,
    clientId,
    findings: geoScoreFindings({
      citability,
      brandAuthority,
      contentEeat,
      technical,
      schema,
      platformTactics,
    }),
  });
  return result;
}
