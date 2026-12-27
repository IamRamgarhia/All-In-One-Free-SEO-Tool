/**
 * Says where a ranking number came from, and how much to trust it.
 *
 * This is not decoration. The two sources measure different things:
 *
 *   Search Console — the average position real users saw on a given day,
 *                    from Google, lagging two to three days
 *   Live check     — the position one datacentre IP was shown just now
 *
 * A tracker that showed both as a bare "#7" would invent movement every
 * time a keyword crossed from one to the other, and the user would go
 * looking for a ranking change that never happened. CLAUDE.md's standing
 * rule after the August audit is that a number shown to a user needs
 * provenance: where it came from, how fresh, how confident. This is that,
 * for rankings.
 */

import { Database, Globe, Layers, Shield } from "lucide-react";
import {
  RANK_SOURCES,
  isRankSource,
  rankProvenance,
  type RankSource,
} from "@/lib/serp/sources";

export function RankSourceBadge({
  source,
  dataDate,
  impressions,
  className,
}: {
  source: RankSource | null | undefined;
  /** The day a GSC figure describes — not the day it was fetched. */
  dataDate?: string | null;
  impressions?: number | null;
  className?: string;
}) {
  if (!source) return null;

  if (source === "gsc") {
    const n = impressions ?? 0;
    // Thresholds match rankConfidence() in rank-gsc.ts. An average built
    // on four impressions is a rumour, and saying so is more useful than
    // a confident-looking number.
    const thin = n < 15;
    return (
      <span
        className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px] font-medium ring-1 ring-inset ${
          thin
            ? "bg-amber-500/10 text-amber-300 ring-amber-500/25"
            : "bg-emerald-500/10 text-emerald-300 ring-emerald-500/25"
        } ${className ?? ""}`}
        title={
          `Google Search Console — the average position real people saw` +
          (dataDate ? ` on ${dataDate}` : "") +
          (n
            ? `, across ${n.toLocaleString()} impression${n === 1 ? "" : "s"}.`
            : ".") +
          (thin
            ? " That's a small sample, so the average can swing a few positions day to day."
            : "") +
          " Search Console data lags two to three days."
        }
      >
        <Database className="size-2.5" />
        Search Console
      </span>
    );
  }

  // Everything that is not Search Console. This used to be a single
  // fallback branch reading "Live check", which was fine while the only
  // other source was the browser — and became wrong the moment SearXNG
  // and Brave joined the chain, because it would have called a
  // metasearch answer something this server was shown. Label and tooltip
  // both come from RANK_SOURCES.
  const meta = isRankSource(source) ? RANK_SOURCES[source] : null;
  const Icon = source === "searxng" ? Layers : source === "brave" ? Shield : Globe;

  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-white/5 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground ring-1 ring-inset ring-white/10 ${className ?? ""}`}
      title={
        (meta?.provenance ?? rankProvenance(source)) +
        (source === "scrape"
          ? ". Expect ±1-2 positions of noise from personalisation and rotating SERP features."
          : "") +
        (source === "brave"
          ? ". Useful as its own series — do not read it as a Google position."
          : "") +
        " Connect Search Console for this client to get Google's own numbers instead."
      }
    >
      <Icon className="size-2.5" />
      {meta?.label ?? source}
    </span>
  );
}

/**
 * The nudge shown above the keyword table when a client hasn't connected
 * Search Console. Deliberately states the concrete benefit rather than
 * "connect your account" — the reason to do it is better data, not
 * completeness for its own sake.
 */
export function ConnectGscNudge({ clientId }: { clientId: number }) {
  return (
    <div className="rounded-lg bg-violet-500/10 px-3 py-2 text-xs ring-1 ring-inset ring-violet-500/25">
      <span className="font-medium text-violet-200">
        These rankings come from live SERP checks.
      </span>{" "}
      <span className="text-muted-foreground">
        Connecting Search Console for this client gives you Google&apos;s own
        numbers instead — more accurate, they cover every query you actually
        appear for, and they can&apos;t be rate-limited or blocked.{" "}
      </span>
      <a
        href={`/clients/${clientId}/edit#google`}
        className="font-medium underline underline-offset-2"
      >
        Connect it
      </a>
    </div>
  );
}
