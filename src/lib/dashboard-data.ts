import { db } from "@/db/client";
import { clients } from "@/db/schema";
import { comparePeriodHalves } from "./period-compare";
import { isNotNull, and, type SQL } from "drizzle-orm";
import {
  getGa4OrganicTraffic,
  getGscQuickWins,
  type GscKeyword,
} from "./google-data";

/**
 * Aggregates GSC + GA4 across every client that has Google linked. Used by
 * the dashboard to show portfolio-level numbers without each panel making N
 * round-trips itself.
 *
 * Each per-client fetch fails silently — one bad token doesn't break the
 * whole dashboard.
 */

export type PortfolioTraffic = {
  /** Number of clients that contributed data */
  clientsContributing: number;
  /** Aggregated daily totals over last 28 days, ascending by date */
  daily: { date: string; sessions: number }[];
  totalSessions: number;
  totalUsers: number;
  totalPageviews: number;
  /** Week-over-week % change in sessions, or null when not enough history */
  deltaPct: number | null;
  /** Per-client mover list — biggest absolute session change */
  movers: PortfolioMover[];
};

export type PortfolioMover = {
  clientId: number;
  clientName: string;
  clientUrl: string;
  recentSessions: number;
  priorSessions: number;
  deltaPct: number | null;
};

export async function getPortfolioTraffic(
  /** Limits the clients to what the user may see: `rowScope()`. */
  scope?: SQL,
): Promise<PortfolioTraffic> {
  const linked = await db
    .select()
    .from(clients)
    .where(and(isNotNull(clients.ga4PropertyId), scope));

  if (linked.length === 0) {
    return {
      clientsContributing: 0,
      daily: [],
      totalSessions: 0,
      totalUsers: 0,
      totalPageviews: 0,
      deltaPct: null,
      movers: [],
    };
  }

  const results = await Promise.all(
    linked.map(async (c) => {
      if (!c.ga4PropertyId) return null;
      const rows = await getGa4OrganicTraffic({
        propertyId: c.ga4PropertyId,
        days: 28,
      });
      return { client: c, rows };
    }),
  );

  const valid = results.filter(
    (r): r is { client: (typeof linked)[number]; rows: Awaited<ReturnType<typeof getGa4OrganicTraffic>> } =>
      r !== null && r.rows.length > 0,
  );

  // Aggregate daily totals across all clients keyed by date
  const dailyMap = new Map<string, { sessions: number }>();
  let totalSessions = 0;
  let totalUsers = 0;
  let totalPageviews = 0;

  for (const { rows } of valid) {
    for (const r of rows) {
      const cur = dailyMap.get(r.date) ?? { sessions: 0 };
      cur.sessions += r.sessions;
      dailyMap.set(r.date, cur);
      totalSessions += r.sessions;
      totalUsers += r.users;
      totalPageviews += r.pageviews;
    }
  }

  const daily = [...dailyMap.entries()]
    .map(([date, { sessions }]) => ({ date, sessions }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const portfolio = comparePeriodHalves(
    daily,
    (r) => r.date,
    (r) => r.sessions,
  );
  const deltaPct = portfolio.deltaPct;

  // Movers: per-client, same period split as the portfolio figure.
  //
  // Splitting on each client's own row count, as this did, meant two
  // clients on the same dashboard could be compared over different
  // periods — a client with gaps in its GA4 data got a different window
  // from one without, and both differed from the portfolio total above.
  const movers: PortfolioMover[] = valid.map(({ client, rows }) => {
    const p = comparePeriodHalves(
      rows,
      (r) => r.date,
      (r) => r.sessions,
    );
    return {
      clientId: client.id,
      clientName: client.name,
      clientUrl: client.url,
      recentSessions: p.recent,
      priorSessions: p.prior,
      deltaPct: p.deltaPct,
    };
  });

  // Biggest absolute movers first (positive or negative)
  movers.sort((a, b) => {
    const da = Math.abs(a.recentSessions - a.priorSessions);
    const db = Math.abs(b.recentSessions - b.priorSessions);
    return db - da;
  });

  return {
    clientsContributing: valid.length,
    daily,
    totalSessions,
    totalUsers,
    totalPageviews,
    deltaPct,
    movers: movers.slice(0, 5),
  };
}

export type PortfolioQuickWin = GscKeyword & {
  clientId: number;
  clientName: string;
};

export async function getPortfolioQuickWins(opts?: {
  limit?: number;
  scope?: SQL;
}): Promise<PortfolioQuickWin[]> {
  const linked = await db
    .select()
    .from(clients)
    .where(and(isNotNull(clients.gscProperty), opts?.scope));

  if (linked.length === 0) return [];

  const results = await Promise.all(
    linked.map(async (c) => {
      if (!c.gscProperty) return [];
      const wins = await getGscQuickWins({
        siteUrl: c.gscProperty,
        days: 28,
        limit: 5,
        minImpressions: 100, // higher bar for the cross-client view
      });
      return wins.map((w) => ({
        ...w,
        clientId: c.id,
        clientName: c.name,
      }));
    }),
  );

  const flat = results.flat();
  flat.sort((a, b) => b.impressions - a.impressions);
  return flat.slice(0, opts?.limit ?? 8);
}
