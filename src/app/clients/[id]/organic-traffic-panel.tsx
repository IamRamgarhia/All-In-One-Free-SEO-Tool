import { TrendingDown, TrendingUp, Activity } from "lucide-react";
import { getGa4AllChannelSessions, getGa4OrganicTraffic } from "@/lib/google-data";
import { comparePeriodHalves } from "@/lib/period-compare";
import { cn } from "@/lib/utils";

export async function OrganicTrafficPanel({
  propertyId,
}: {
  propertyId: string;
}) {
  const organicRows = await getGa4OrganicTraffic({
    propertyId,
    days: 28,
    throwOnError: true,
  }).catch(() => null);
  const rows = organicRows ?? [];
  const allChannelSessions =
    organicRows?.length === 0
      ? await getGa4AllChannelSessions({ propertyId, days: 28 })
      : null;

  const totals = rows.reduce(
    (acc, r) => ({
      sessions: acc.sessions + r.sessions,
      users: acc.users + r.users,
      pageviews: acc.pageviews + r.pageviews,
    }),
    { sessions: 0, users: 0, pageviews: 0 },
  );

  // Period-over-period change in sessions. The comment here said
  // "week-over-week" over a 28-day fetch, which it never was.
  const period = comparePeriodHalves(
    rows,
    (r) => r.date,
    (r) => r.sessions,
  );
  const delta = period.deltaPct;
  const daysPerHalf = period.daysPerHalf;

  return (
    <section className="glass-apple relative overflow-hidden rounded-2xl">
      <header className="relative flex items-center justify-between border-b border-white/[0.06] px-5 py-4">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <Activity className="size-4 text-cyan-300" />
            Organic traffic (last 28 days)
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            GA4 Organic Search metrics, with all-channel sessions shown when
            there are no organic rows.
          </p>
        </div>
      </header>

      {rows.length === 0 ? (
        <div className="px-5 py-8 text-center text-sm text-muted-foreground">
          {organicRows === null ? (
            "GA4 organic traffic is unavailable."
          ) : (
            <>
              <p>0 Organic Search sessions.</p>
              {allChannelSessions !== null && (
                <p>{allChannelSessions.toLocaleString()} sessions across all channels.</p>
              )}
            </>
          )}
        </div>
      ) : (
        <div className="relative space-y-4 p-5">
          <div className="grid gap-4 sm:grid-cols-3">
            <Metric
              label="Sessions"
              value={totals.sessions}
              delta={delta}
              deltaPeriod={daysPerHalf}
              accent="cyan"
            />
            <Metric
              label="Users"
              value={totals.users}
              accent="violet"
            />
            <Metric
              label="Pageviews"
              value={totals.pageviews}
              accent="emerald"
            />
          </div>
          <Sparkline values={rows.map((r) => r.sessions)} />
        </div>
      )}
    </section>
  );
}

function Metric({
  label,
  value,
  delta,
  deltaPeriod,
  accent,
}: {
  label: string;
  value: number;
  delta?: number | null;
  /** Days on each side of the comparison, so the label can name it. */
  deltaPeriod?: number;
  accent: "cyan" | "violet" | "emerald";
}) {
  const accentText = {
    cyan: "text-gradient-cyan",
    violet: "text-gradient-violet",
    emerald: "text-gradient-emerald",
  }[accent];

  return (
    <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
      <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
        {label}
      </div>
      <div className={cn("mt-1 text-3xl font-semibold tabular-nums", accentText)}>
        {value.toLocaleString()}
      </div>
      {typeof delta === "number" && (
        <div
          className={`mt-1 inline-flex items-center gap-1 text-[11px] font-medium ${
            delta > 0
              ? "text-emerald-300"
              : delta < 0
                ? "text-rose-300"
                : "text-muted-foreground"
          }`}
        >
          {delta > 0 ? (
            <TrendingUp className="size-3" />
          ) : delta < 0 ? (
            <TrendingDown className="size-3" />
          ) : null}
          {delta > 0 ? "+" : ""}
          {delta}%{" "}
          {deltaPeriod
            ? `· last ${deltaPeriod}d vs prior ${deltaPeriod}d`
            : "vs prior period"}
        </div>
      )}
    </div>
  );
}

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const w = 600;
  const h = 60;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const range = max - min || 1;
  const step = w / (values.length - 1);
  const points = values
    .map((v, i) => `${i * step},${h - ((v - min) / range) * h}`)
    .join(" ");

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="none"
      className="h-16 w-full"
    >
      <defs>
        <linearGradient id="spark-fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.4" />
          <stop offset="100%" stopColor="var(--primary)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon
        points={`0,${h} ${points} ${w},${h}`}
        fill="url(#spark-fill)"
      />
      <polyline
        points={points}
        fill="none"
        stroke="var(--primary)"
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
