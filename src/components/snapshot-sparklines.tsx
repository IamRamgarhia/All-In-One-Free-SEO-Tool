import { db } from "@/db/client";
import { clientMetricSnapshots } from "@/db/schema";
import { asc, eq } from "drizzle-orm";
import { TrendingDown, TrendingUp } from "lucide-react";
import { updatesNear } from "@/lib/algorithm-updates";
import { getRankingUpdates } from "@/lib/google-updates-store";

/**
 * Server component that pulls every snapshot for a client (sorted oldest
 * first) and renders four small SVG sparklines: clicks, sessions, top-10
 * keywords, and health score. If no snapshots exist yet, renders a hint
 * pointing to the daily-agent / weekly cron.
 */
export async function SnapshotSparklines({ clientId }: { clientId: number }) {
  const snapshots = await db
    .select()
    .from(clientMetricSnapshots)
    .where(eq(clientMetricSnapshots.clientId, clientId))
    .orderBy(asc(clientMetricSnapshots.capturedAt));

  if (snapshots.length === 0) {
    return null;
  }

  const dates = snapshots.map((s) => s.capturedAt);
  const series = [
    {
      label: "Organic clicks (28d)",
      values: snapshots.map((s) => s.organicClicks),
      tone: "var(--chart-1)",
    },
    {
      label: "GA4 sessions (28d)",
      values: snapshots.map((s) => s.ga4Sessions),
      tone: "var(--chart-2)",
    },
    {
      label: "Top-10 keywords",
      values: snapshots.map((s) => s.top10Count),
      tone: "var(--chart-4)",
    },
    {
      label: "Health score",
      values: snapshots.map((s) => s.healthScore),
      tone: "var(--chart-3)",
    },
  ];

  // Overlapping algo-update windows for annotation
  const minTs = Math.min(...dates.map((d) => d.getTime()));
  const maxTs = Math.max(...dates.map((d) => d.getTime()));
  const algoOverlaps = updatesNear(
    await getRankingUpdates(),
    new Date(minTs).toISOString(),
    new Date(maxTs).toISOString(),
    0,
  );

  return (
    <section className="glass-apple relative overflow-hidden rounded-2xl">
      <header className="border-b border-white/[0.06] px-5 py-3">
        <h2 className="text-sm font-semibold">Trend over time</h2>
        <p className="mt-0.5 text-[11px] text-muted-foreground">
          {snapshots.length} snapshot{snapshots.length === 1 ? "" : "s"}{" "}
          captured · earliest{" "}
          {snapshots[0].capturedAt.toLocaleDateString()}
        </p>
      </header>
      <div className="grid gap-3 p-5 sm:grid-cols-2">
        {series.map((s) => (
          <Sparkline key={s.label} label={s.label} values={s.values} dates={dates} tone={s.tone} algoOverlaps={algoOverlaps} />
        ))}
      </div>
    </section>
  );
}

function Sparkline({
  label,
  values,
  dates,
  tone,
  algoOverlaps,
}: {
  label: string;
  values: (number | null)[];
  dates: Date[];
  tone: string;
  algoOverlaps: { date: string; endDate?: string; name: string; type: string }[];
}) {
  const present = values
    .map((v, i) => ({ v, i }))
    .filter((p): p is { v: number; i: number } => typeof p.v === "number");

  if (present.length === 0) {
    return (
      <div className="rounded-xl border border-white/5 bg-black/20 px-4 py-3">
        <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
          {label}
        </div>
        <div className="mt-1 text-xs text-muted-foreground">no data yet</div>
      </div>
    );
  }

  const W = 220;
  const H = 48;
  const minVal = Math.min(...present.map((p) => p.v));
  const maxVal = Math.max(...present.map((p) => p.v));
  const range = Math.max(maxVal - minVal, 1);
  // By date, like the update windows behind the line.
  const start = dates[0].getTime();
  const span = Math.max(1, dates[dates.length - 1].getTime() - start);
  const x = (t: number) => ((t - start) / span) * W;
  const points = present.map(
    (p) =>
      `${x(dates[p.i].getTime()).toFixed(1)},${(H - ((p.v - minVal) / range) * H).toFixed(1)}`,
  );
  const path = `M ${points.join(" L ")}`;

  const first = present[0].v;
  const last = present[present.length - 1].v;
  const delta = last - first;
  const deltaPct = first !== 0 ? Math.round((delta / first) * 100) : 0;
  const isUp = delta > 0;
  const isFlat = Math.abs(delta) < (range * 0.05);

  return (
    <div className="rounded-xl border border-white/5 bg-black/20 px-4 py-3">
      <div className="flex items-center justify-between">
        <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
          {label}
        </div>
        <div
          className={`inline-flex items-center gap-0.5 text-[10px] font-bold ${
            isFlat
              ? "text-muted-foreground"
              : isUp
                ? "text-emerald-300"
                : "text-rose-300"
          }`}
        >
          {!isFlat && (isUp ? <TrendingUp className="size-3" /> : <TrendingDown className="size-3" />)}
          {isFlat ? "→" : `${delta > 0 ? "+" : ""}${deltaPct}%`}
        </div>
      </div>
      <div className="mt-1 flex items-center justify-between gap-2">
        <div className="text-base font-semibold tabular-nums">{last.toLocaleString()}</div>
        <svg
          width={W}
          height={H}
          viewBox={`0 0 ${W} ${H}`}
          className="block"
        >
          {/* Algo-update windows behind the line */}
          {(() => {
            if (present.length < 2 || dates.length < 2) return null;
            return algoOverlaps.map((u) => {
              const us = Math.max(start, new Date(u.date).getTime());
              const ue = Math.min(start + span, new Date(u.endDate ?? u.date).getTime());
              const x1 = x(us);
              const x2 = x(ue);
              const tone =
                u.type === "spam"
                  ? "var(--destructive)"
                  : u.type === "core"
                    ? "var(--chart-3)"
                    : "var(--chart-2)";
              return (
                <rect
                  key={`${u.name}-${u.date}`}
                  x={x1}
                  y={0}
                  width={Math.max(2, x2 - x1)}
                  height={H}
                  fill={tone}
                  opacity={0.18}
                >
                  <title>{`${u.name} (${u.date}${u.endDate ? ` → ${u.endDate}` : ""})`}</title>
                </rect>
              );
            });
          })()}
          <path
            d={path}
            fill="none"
            stroke={tone}
            strokeWidth={1.6}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* fill under the line */}
          <path
            d={`${path} L ${x(dates[present[present.length - 1].i].getTime())},${H} L ${x(dates[present[0].i].getTime())},${H} Z`}
            fill={tone}
            opacity={0.12}
          />
        </svg>
      </div>
    </div>
  );
}
