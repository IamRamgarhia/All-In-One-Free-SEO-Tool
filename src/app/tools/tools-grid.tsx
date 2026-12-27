"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ChevronDown,
  Pin,
  PinOff,
  Search as SearchIcon,
  Wrench,
  X,
} from "lucide-react";
import { PageHeader } from "@/components/shell/page-header";
import { useStoredState } from "@/components/use-stored-state";
import {
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  COLLAPSED_BY_DEFAULT,
  categoryOf,
  isRetired,
  type ToolCategoryId,
} from "@/lib/tool-categories";
import {
  badgeFor,
  capabilityOf,
  worksIn,
  type ConnectionMode,
  type ToolBadge,
} from "@/lib/tool-capabilities";
// The header used to claim "100+ SEO utilities" in hardcoded text while
// a computed count sat one import away, and the real number is 83
// current tools. Rule 4: never a second hardcoded copy of something that
// already exists — least of all a number, which drifts in silence.
import { LISTED_TOOL_COUNT } from "@/lib/connection-coverage";
import { TOOLS } from "@/lib/tool-registry";
import { NAV_ITEMS } from "@/components/shell/nav-items";
import {
  ACCOUNTS,
  NO_SOURCES,
  isHiddenSearchTool,
  missingAccount,
  type AccountId,
  type ConnectedSources,
} from "@/lib/tool-needs";

// The list itself now lives in lib/tool-registry.ts, so that global
// search, the capability generator and this grid all read one array.
// Ten finished tools were in none of those surfaces when they were four
// separate lists. See that file's header.
const tools = TOOLS;

// Free is the brand colour because "will this cost me anything?" is what
// people scan this grid for. Everything else is neutral.
const badgeTone: Record<ToolBadge["tone"], string> = {
  free: "bg-primary/10 text-primary ring-primary/25",
  chat: "bg-primary/10 text-primary ring-primary/25",
  key: "bg-muted text-muted-foreground ring-border",
  partial: "bg-muted text-foreground ring-border",
};

// CATEGORY_ORDER now lives in lib/tool-categories alongside the labels
// and the assignments. It was defined here as a second list of the same
// category ids — the pattern CLAUDE.md's fourth standing rule names, and
// the two would have drifted the moment a category was added.

type Tool = (typeof tools)[number];

const PINNED_KEY = "seo:tools-pinned";

/** Stable identity — useSyncExternalStore requires a stable fallback. */
const NO_PINS: ReadonlySet<string> = new Set<string>();

function parsePinned(raw: string): ReadonlySet<string> {
  const arr = JSON.parse(raw);
  return Array.isArray(arr) ? new Set(arr.map(String)) : NO_PINS;
}

const serializePinned = (set: ReadonlySet<string>) =>
  JSON.stringify(Array.from(set));

export function ToolsGrid({
  mode = "none",
  connected = NO_SOURCES,
}: {
  mode?: ConnectionMode;
  /** Accounts and search sources that work right now. */
  connected?: ConnectedSources;
}) {
  const [query, setQuery] = useState("");
  // Closed on every visit; a search opens it, like the other sections.
  const [blockedOpen, setBlockedOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  // useSyncExternalStore rather than useState + a hydrate effect: the
  // old version rendered with zero pins, committed that, then re-rendered
  // with the real set — so pinned tools visibly jumped to the top a beat
  // after the page appeared.
  const [pinned, setPinned] = useStoredState<ReadonlySet<string>>(
    PINNED_KEY,
    NO_PINS,
    parsePinned,
  );

  function togglePin(href: string) {
    const next = new Set(pinned);
    if (next.has(href)) next.delete(href);
    else next.add(href);
    setPinned(next, serializePinned);
  }

  // Which collapsed sections the user has opened. Deliberately NOT
  // persisted: "Occasional" being closed is the default state we want on
  // every visit, and remembering that someone once expanded it would
  // slowly undo the whole point.
  const [expanded, setExpanded] = useState<ReadonlySet<ToolCategoryId>>(
    new Set(),
  );

  const q = query.trim().toLowerCase();
  const searchMatches = useMemo(() => {
    if (!q) return tools;
    return tools.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q),
    );
  }, [q]);

  // Tools that cannot run with what is connected go to one folded section
  // at the end, instead of being hidden behind a setting or mixed in with
  // the ones that work. They move back by themselves once AI is available.
  //
  // Same for tools waiting on an account. Search tools that nothing can
  // answer are left out and named in one line at the foot instead.
  const [filteredTools, blockedTools, accountTools] = useMemo(() => {
    const works: Tool[] = [];
    const blocked: Tool[] = [];
    const waiting = new Map<AccountId, Tool[]>();
    for (const t of searchMatches) {
      if (isRetired(t.href) || isHiddenSearchTool(t.href, connected)) continue;
      const account = missingAccount(t.href, connected);
      if (account) {
        waiting.set(account, [...(waiting.get(account) ?? []), t]);
        continue;
      }
      (worksIn(capabilityOf(t.href), mode) ? works : blocked).push(t);
    }
    return [works, blocked, waiting];
  }, [searchMatches, mode, connected]);
  const hiddenTools = useMemo(
    () =>
      tools.filter(
        (t) => !isRetired(t.href) && isHiddenSearchTool(t.href, connected),
      ),
    [connected],
  );

  // Menu pages are held back by the same rule, so they are named here too.
  const hiddenNames = [
    ...hiddenTools.map((t) => t.title),
    ...NAV_ITEMS.filter(
      (n) =>
        isHiddenSearchTool(n.href, connected) &&
        !tools.some((t) => t.href === n.href),
    ).map((n) => n.label),
  ];
  const accountCount = [...accountTools.values()].flat().length;

  const pinnedTools = useMemo(
    () => tools.filter(
        (t) => pinned.has(t.href) && !isHiddenSearchTool(t.href, connected),
      ),
    [pinned, connected],
  );

  // Bucket every (filtered) tool into its category, skipping retired
  // ones. Retired means "superseded by a better tool for the same job",
  // not deleted — the routes still work, so bookmarks and links inside
  // old reports keep functioning. They just stop competing for
  // attention with the tool that replaced them.
  const byCategory = new Map<ToolCategoryId, Tool[]>();
  for (const t of filteredTools) {
    const cat = categoryOf(t.href);
    const arr = byCategory.get(cat) ?? [];
    arr.push(t);
    byCategory.set(cat, arr);
  }

  const totalMatches = filteredTools.length + blockedTools.length + accountCount;
  const showBlocked = blockedOpen || q !== "";
  const showAccount = accountOpen || q !== "";

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tools"
        description={`${LISTED_TOOL_COUNT - hiddenTools.length} SEO utilities. Pin the ones you use daily and they'll stick to the top.`}
        icon={Wrench}
      />

      {/* Filter row */}
      <div className="sticky top-2 z-20 -mx-2 rounded-2xl border border-white/[0.06] bg-card/70 px-2 py-2 backdrop-blur supports-[backdrop-filter]:bg-card/50">
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter tools… (Cmd / Ctrl + K opens global search)"
            className="h-10 w-full rounded-md border border-white/10 bg-background/60 pl-10 pr-10 text-sm focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/40"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="absolute right-2 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded text-muted-foreground hover:bg-white/10 hover:text-foreground"
              aria-label="Clear filter"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>
        {q && (
          <p className="mt-1.5 px-1 text-[11px] text-muted-foreground">
            {totalMatches} {totalMatches === 1 ? "match" : "matches"}
          </p>
        )}
      </div>

      {/* Pinned — only render when the user actually has favorites
          AND we're not filtering (filter takes over the viewport) */}
      {!q && pinnedTools.length > 0 && (
        <section className="space-y-3">
          <header>
            <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
              <Pin className="size-4 text-primary" />
              Pinned
              <span className="text-xs font-normal text-muted-foreground">
                ({pinnedTools.length})
              </span>
            </h2>
          </header>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {pinnedTools.map((t) => (
              <ToolCard
                key={t.href}
                tool={t}
                pinned
                onTogglePin={() => togglePin(t.href)}
                badge={badgeFor(capabilityOf(t.href), mode)}
                missing={
                  missingAccount(t.href, connected)
                    ? "an account"
                    : worksIn(capabilityOf(t.href), mode)
                      ? null
                      : "AI connected"
                }
              />
            ))}
          </div>
        </section>
      )}

      {/* Category jump-links — hidden while filtering since the
          filtered view shows everything in one flat-ish list */}
      {!q && (
        <nav className="flex flex-wrap gap-1.5">
          {CATEGORY_ORDER.map((cat) => {
            const list = byCategory.get(cat);
            if (!list || list.length === 0) return null;
            return (
              <a
                key={cat}
                href={`#cat-${cat}`}
                className="inline-flex items-center gap-1 rounded-full bg-white/5 px-2.5 py-1 text-xs text-muted-foreground ring-1 ring-inset ring-white/10 transition-colors hover:bg-white/10 hover:text-foreground"
              >
                {CATEGORY_LABELS[cat].label}
                <span className="rounded-full bg-white/10 px-1.5 text-[10px]">
                  {list.length}
                </span>
              </a>
            );
          })}
        </nav>
      )}

      {totalMatches === 0 && q && (
        <div className="rounded-2xl border border-white/5 bg-card/40 p-10 text-center text-sm text-muted-foreground">
          No tools match &ldquo;{query}&rdquo;. Try a different keyword.
        </div>
      )}

      {CATEGORY_ORDER.map((cat) => {
        const list = byCategory.get(cat);
        if (!list || list.length === 0) return null;
        const meta = CATEGORY_LABELS[cat];

        // "Occasional" is collapsed until asked for. It holds the tools
        // that are genuinely useful a few times a year — migrations,
        // one-off generators — and showing them next to the daily ones
        // is what made ninety-nine tools feel like a wall. Filtering
        // expands everything, because then the user has told us what
        // they're looking for.
        const collapsible = COLLAPSED_BY_DEFAULT.includes(cat) && !q;
        const open = !collapsible || expanded.has(cat);

        return (
          <section
            key={cat}
            id={`cat-${cat}`}
            className="scroll-mt-20 space-y-3"
          >
            <header className="space-y-0.5">
              {collapsible ? (
                <button
                  type="button"
                  onClick={() =>
                    setExpanded((prev) => {
                      const next = new Set(prev);
                      if (next.has(cat)) next.delete(cat);
                      else next.add(cat);
                      return next;
                    })
                  }
                  className="flex w-full items-center gap-2 text-left"
                  aria-expanded={open}
                >
                  <h2 className="text-lg font-semibold tracking-tight">
                    {meta.label}
                    <span className="ml-2 text-xs font-normal text-muted-foreground">
                      ({list.length})
                    </span>
                  </h2>
                  <ChevronDown
                    className={`size-4 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`}
                  />
                </button>
              ) : (
                <h2 className="text-lg font-semibold tracking-tight">
                  {meta.label}
                  <span className="ml-2 text-xs font-normal text-muted-foreground">
                    ({list.length})
                  </span>
                </h2>
              )}
              <p className="text-xs text-muted-foreground">
                {meta.description}
              </p>
            </header>
            {open && (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {list.map((t) => (
                  <ToolCard
                    key={t.href}
                    tool={t}
                    pinned={pinned.has(t.href)}
                    onTogglePin={() => togglePin(t.href)}
                    badge={badgeFor(capabilityOf(t.href), mode)}
                    missing={null}
                  />
                ))}
              </div>
            )}
          </section>
        );
      })}

      {accountCount > 0 && (
        <section id="needs-account" className="scroll-mt-20 rounded-xl border border-border">
          <button
            type="button"
            onClick={() => setAccountOpen(!showAccount)}
            aria-expanded={showAccount}
            className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
          >
            <span>
              <span className="block text-sm font-semibold">
                Needs an account ({accountCount})
              </span>
              <span className="block text-xs text-muted-foreground">
                These read your own data, so they work once you connect it. All free.
              </span>
            </span>
            <ChevronDown
              className={`size-4 shrink-0 text-muted-foreground transition-transform ${showAccount ? "rotate-180" : ""}`}
            />
          </button>
          {showAccount && (
            <div className="space-y-6 border-t border-border p-4">
              {[...accountTools].map(([account, list]) => (
                <div key={account} className="space-y-3">
                  <p className="flex flex-wrap items-baseline gap-x-3 text-sm">
                    <span className="font-medium">{ACCOUNTS[account].label}</span>
                    <Link
                      href={ACCOUNTS[account].href}
                      className="text-primary underline underline-offset-2"
                    >
                      Connect<span className="sr-only"> {ACCOUNTS[account].label}</span>
                    </Link>
                  </p>
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {list.map((t) => (
                      <ToolCard
                        key={t.href}
                        tool={t}
                        pinned={pinned.has(t.href)}
                        onTogglePin={() => togglePin(t.href)}
                        badge={badgeFor(capabilityOf(t.href), mode)}
                        missing="an account"
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {blockedTools.length > 0 && (
        <section id="needs-ai" className="scroll-mt-20 rounded-xl border border-border">
          <button
            type="button"
            onClick={() => setBlockedOpen(!showBlocked)}
            aria-expanded={showBlocked}
            className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
          >
            <span>
              <span className="block text-sm font-semibold">
                Needs AI connected ({blockedTools.length})
              </span>
              <span className="block text-xs text-muted-foreground">
                These write text for you, so something has to do the writing.
              </span>
            </span>
            <ChevronDown
              className={`size-4 shrink-0 text-muted-foreground transition-transform ${showBlocked ? "rotate-180" : ""}`}
            />
          </button>
          {showBlocked && (
            <div className="space-y-4 border-t border-border p-4">
              <p className="text-sm text-muted-foreground">
                {mode === "mcp" ? (
                  <>
                    Your chat app is connected but not waiting for work. Open it and say{" "}
                    <strong className="text-foreground">
                      &ldquo;Be the AI behind my SEO tool&rdquo;
                    </strong>
                    , then reload this page.{" "}
                  </>
                ) : (
                  <>
                    Your own Claude app can do it, or a key. Gemini and Groq have
                    free ones.{" "}
                  </>
                )}
                <Link
                  href={mode === "mcp" ? "/use-with-claude" : "/settings#ai"}
                  className="text-primary underline underline-offset-2"
                >
                  {mode === "mcp" ? "How this works" : "Connect AI"}
                </Link>
              </p>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {blockedTools.map((t) => (
                  <ToolCard
                    key={t.href}
                    tool={t}
                    pinned={pinned.has(t.href)}
                    onTogglePin={() => togglePin(t.href)}
                    badge={badgeFor(capabilityOf(t.href), mode)}
                    missing="AI connected"
                  />
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {hiddenNames.length > 0 && !q && (
        <p id="hidden-search-tools" className="text-sm text-muted-foreground">
          {hiddenNames.length} pages that read live search results are not
          listed, because search engines block automated lookups and nothing
          is set up to answer instead:{" "}
          {hiddenNames.join(", ")}.{" "}
          <Link
            href="/settings#rank-sources"
            className="text-primary underline underline-offset-2"
          >
            Set up a search source
          </Link>
        </p>
      )}
    </div>
  );
}

function ToolCard({
  tool,
  pinned,
  onTogglePin,
  badge,
  missing,
}: {
  tool: Tool;
  pinned: boolean;
  onTogglePin: () => void;
  badge: ToolBadge | null;
  /** What this tool is waiting for, in words, or null when it can run. */
  missing: string | null;
}) {
  return (
    <div className="glass-apple lift-on-hover group relative overflow-hidden rounded-2xl">
      <Link
        href={tool.href}
        {...("external" in tool && tool.external
          ? { target: "_blank", rel: "noreferrer noopener" }
          : {})}
        className="relative block p-5"
      >
        <div className="space-y-3">
          <div
            className="inline-flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary"
          >
            <tool.icon className="size-5" />
          </div>
          <h3 className="pr-7 text-base font-semibold">
            {tool.title}
            {missing && <span className="sr-only"> (needs {missing})</span>}
          </h3>
          <p className="text-sm text-muted-foreground">{tool.description}</p>
          {badge && (
            <span
              title={badge.detail}
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${badgeTone[badge.tone]}`}
            >
              {badge.label}
            </span>
          )}
        </div>
      </Link>
      {/* Pin button is a sibling of the Link so clicks on it don't
          navigate to the tool. Visible on hover or when already pinned. */}
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onTogglePin();
        }}
        title={pinned ? "Unpin from top" : "Pin to top"}
        aria-label={pinned ? "Unpin tool" : "Pin tool"}
        className={`absolute right-3 top-3 grid size-7 place-items-center rounded-md transition-all ${
          pinned
            ? "bg-primary/15 text-primary ring-1 ring-inset ring-primary/30 opacity-100"
            : "text-muted-foreground opacity-0 ring-1 ring-inset ring-white/10 hover:bg-white/10 hover:text-foreground group-hover:opacity-100"
        }`}
      >
        {pinned ? <Pin className="size-3.5" /> : <PinOff className="size-3.5" />}
      </button>
    </div>
  );
}
