import Link from "next/link";
import { History, Wrench } from "lucide-react";
import { recentTools, topToolsByUsage, type ToolUsage } from "@/lib/tool-runs";
import { toolByHref } from "@/lib/tool-registry";
import { getConnectedSources } from "@/lib/connected-sources";
import { rowScope } from "@/lib/client-scope";
import { toolRuns } from "@/db/schema";
import { isHiddenSearchTool, type ConnectedSources } from "@/lib/tool-needs";

const hrefOf = (toolId: string) =>
  toolId.startsWith("/") ? toolId : `/tools/${toolId}`;

/**
 * Name each entry after the tool. These showed the label of the last run,
 * which is the address it was run on, so eight different tools read as
 * the same cut-off URL. An id with no tool page behind it is left out,
 * and so is a search tool nothing can currently answer.
 */
const named = (rows: ToolUsage[], connected: ConnectedSources) =>
  rows.flatMap((r) => {
    const tool = toolByHref(hrefOf(r.toolId));
    return tool && !isHiddenSearchTool(tool.href, connected) ? [{ ...r, label: tool.title, lastTarget: r.label }] : [];
  });

function ago(d: Date | null): string {
  if (!d) return "";
  const mins = Math.round((Date.now() - d.getTime()) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

function Rail({
  title,
  hint,
  icon: Icon,
  items,
}: {
  title: string;
  hint: string;
  icon: typeof Wrench;
  items: ReturnType<typeof named>;
}) {
  if (items.length === 0) return null;
  return (
    <section className="glass-apple relative overflow-hidden rounded-2xl">
      <header className="flex items-baseline gap-2 border-b border-white/[0.06] px-5 py-3">
        <Icon className="size-3.5 shrink-0 text-muted-foreground" />
        <h2 className="text-sm font-semibold">{title}</h2>
        <p className="text-[11px] text-muted-foreground">{hint}</p>
      </header>
      <ul className="flex flex-wrap gap-2 p-4">
        {items.map((t) => (
          <li key={t.toolId}>
            <Link
              href={hrefOf(t.toolId)}
              title={`Last run on ${t.lastTarget}`}
              className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-background/50 px-3 py-1.5 text-xs transition-colors hover:border-ring/50 hover:bg-accent"
            >
              <span className="max-w-[28ch] truncate font-medium">
                {t.label}
              </span>
              <span className="text-[10px] text-muted-foreground">
                {t.runs > 1 ? `${t.runs}x` : ago(t.lastRunAt)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Usage-driven shortcuts above the full tool grid.
 *
 * /tools lists ~95 tools at identical visual weight, so a freelancer
 * who reaches for the same six every week re-finds them in a wall of
 * equals every time. Pinning exists, but it asks the user to curate
 * before it helps — and nobody curates on day one.
 *
 * Every run is already logged, so the ordering can come for free. Both
 * rails render nothing on a fresh install rather than showing an empty
 * shell, so the page is unchanged until there's real signal.
 */
export async function MostUsedTools() {
  let recent: Awaited<ReturnType<typeof recentTools>> = [];
  let top: Awaited<ReturnType<typeof topToolsByUsage>> = [];
  let connected: ConnectedSources;
  try {
    const scope = await rowScope(toolRuns.clientId);
    [recent, top, connected] = await Promise.all([
      recentTools(6, scope),
      topToolsByUsage(8, scope),
      getConnectedSources(),
    ]);
  } catch {
    return null;
  }

  // With only a handful of runs the two rails are the same list; show
  // one until there's enough history for "most used" to say anything
  // "recent" doesn't.
  const showTop = top.length > 0 && top.some((t) => t.runs > 1);

  return (
    <>
      <Rail
        title="Pick up where you left off"
        hint="your most recent runs"
        icon={History}
        items={named(recent, connected)}
      />
      {showTop && (
        <Rail
          title="You use these most"
          hint="across this workspace"
          icon={Wrench}
          items={named(top, connected)}
        />
      )}
    </>
  );
}
