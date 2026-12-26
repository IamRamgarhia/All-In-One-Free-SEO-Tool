"use client";

import { useActionState, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import type { Part, YandexSite } from "@/lib/yandex-webmaster";
import { fetchYandexReport, fetchYandexSites, type YandexState } from "./actions";

const field =
  "h-9 w-full rounded-md border border-white/10 bg-card/60 px-3 text-sm focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/40";
const count = (n: number | null) => (n === null ? "—" : Math.round(n).toLocaleString("en-US"));

export function YandexTool() {
  const [sites, setSites] = useState<YandexSite[] | null>(null);
  const [siteError, setSiteError] = useState<string | null>(null);
  const [state, action, pending] = useActionState<YandexState, FormData>(
    fetchYandexReport,
    null,
  );

  useEffect(() => {
    void fetchYandexSites().then((r) => {
      if (r.ok) setSites(r.sites);
      else setSiteError(r.error);
    });
  }, []);

  if (siteError) return <Problem text={siteError} />;
  if (!sites) {
    return (
      <p className="inline-flex items-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="size-3 animate-spin" /> Loading your sites…
      </p>
    );
  }
  if (sites.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        There are no sites in this Yandex Webmaster account yet. Add and verify one at
        webmaster.yandex.com, then reload this page.
      </p>
    );
  }

  const report = state?.ok ? state.report : null;
  return (
    <>
      <form action={action} className="glass-apple flex flex-wrap items-end gap-3 rounded-2xl p-5">
        <label className="min-w-56 flex-1 space-y-1 text-xs text-muted-foreground">
          <span>Site</span>
          <select name="hostId" className={field}>
            {sites.map((s) => (
              <option key={s.id} value={s.id} disabled={!s.verified}>
                {s.url}
                {s.verified ? "" : " (not verified)"}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-xs text-muted-foreground">
          <span>Period</span>
          <select name="days" className={field}>
            <option value="default">Last week</option>
            <option value="28">Last 28 days</option>
            <option value="90">Last 90 days</option>
          </select>
        </label>
        <button
          type="submit"
          disabled={pending}
          className="inline-flex h-9 items-center rounded-md bg-cyan-500/15 px-4 text-xs font-medium text-cyan-700 ring-1 ring-inset ring-cyan-500/30 hover:bg-cyan-500/25 disabled:opacity-50 dark:text-cyan-300"
        >
          {pending ? "Loading…" : "Get Yandex data"}
        </button>
      </form>

      {state && !state.ok && <Problem text={state.error} />}

      {report && (
        <>
          <Section title="Indexing" part={report.summary}>
            {(s) => (
              <dl className="grid gap-4 p-5 sm:grid-cols-3">
                <Stat label="Pages in Yandex search" value={count(s.pagesInSearch)} />
                <Stat label="Pages left out" value={count(s.pagesExcluded)} />
                <Stat label="Yandex site quality score" value={count(s.sqi)} />
              </dl>
            )}
          </Section>

          <Section title="Problems Yandex found" part={report.problems}>
            {(rows) => (
              <Table
                cols={["Problem", "Severity"]}
                rows={rows.map((p) => [p.label, p.severity])}
                empty="Yandex reports no problems for this site."
              />
            )}
          </Section>

          <Section title="Top queries in Yandex" part={report.queries}>
            {(q) => (
              <>
                {q.from && q.to && (
                  <p className="px-5 pt-3 text-xs text-muted-foreground">
                    {q.from} to {q.to}, as reported by Yandex. Most shown first, up to 100.
                  </p>
                )}
                <Table
                  cols={["Query", "Clicks", "Impressions", "CTR", "Avg. position"]}
                  rows={q.rows.map((r) => [
                    r.query,
                    count(r.clicks),
                    count(r.impressions),
                    r.ctr === null ? "—" : `${(r.ctr * 100).toFixed(1)}%`,
                    r.position === null ? "—" : r.position.toFixed(1),
                  ])}
                  empty="Yandex has no query data for this period."
                />
              </>
            )}
          </Section>

          <Section title="Sitemaps" part={report.sitemaps}>
            {(rows) => (
              <Table
                cols={["Sitemap", "Pages", "Errors", "Last read"]}
                rows={rows.map((s) => [s.url, count(s.urls), count(s.errors), s.lastRead ?? "—"])}
                empty="Yandex knows of no sitemap for this site."
              />
            )}
          </Section>
        </>
      )}
    </>
  );
}

function Problem({ text }: { text: string }) {
  return (
    <p
      role="alert"
      className="rounded-md bg-rose-500/10 px-3 py-2 text-xs text-rose-700 ring-1 ring-inset ring-rose-500/30 dark:text-rose-300"
    >
      {text}
    </p>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-xl font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function Section<T>({
  title,
  part,
  children,
}: {
  title: string;
  part: Part<T>;
  children: (data: T) => React.ReactNode;
}) {
  return (
    <section className="glass-apple overflow-hidden rounded-2xl">
      <h2 className="border-b border-white/[0.06] px-5 py-3 text-sm font-semibold">{title}</h2>
      {part.ok ? children(part.data) : <div className="p-5"><Problem text={part.error} /></div>}
    </section>
  );
}

function Table({ cols, rows, empty }: { cols: string[]; rows: string[][]; empty: string }) {
  if (rows.length === 0) {
    return <p className="px-5 py-4 text-xs text-muted-foreground">{empty}</p>;
  }
  const align = (i: number) => (i === 0 ? "break-words text-left" : "text-right tabular-nums");
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-white/[0.06] text-xs text-muted-foreground">
            {cols.map((c, i) => (
              <th key={c} className={`px-5 py-3 font-medium ${align(i)}`}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-white/[0.04]">
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((cell, j) => (
                <td key={j} className={`px-5 py-2.5 ${align(j)}`}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
