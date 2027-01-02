import { db } from "@/db/client";
import { audits, clients, tasks } from "@/db/schema";
import { OPEN_TASK_STATUSES } from "@/lib/task-status";

export const dynamic = "force-dynamic";

import { and, count, desc, eq, inArray } from "drizzle-orm";
import {
  ArrowUpRight,
  Bot,
  ClipboardList,
  FileDown,
  Link2,
  ListChecks,
  Search,
  Sparkles,
  Users,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { Suspense } from "react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { StatCard } from "@/components/ui/stat-card";
import { ScoreGauge } from "@/components/ui/score-gauge";
import { AreaChart } from "@/components/ui/area-chart";
import { Skeleton } from "@/components/ui/skeleton";
import { MaintainerCredit } from "@/components/shell/maintainer-credit";
import Link from "next/link";
import { PortfolioTrafficPanel } from "./portfolio-traffic-panel";
import { PortfolioQuickWinsPanel } from "./portfolio-quick-wins-panel";
import { MorningBriefing } from "./morning-briefing";
import { AgencyWeekInReview } from "./agency-week";
import { OnboardingChecklistPanel } from "./onboarding-checklist-panel";
import { AutonomyPrompt } from "./autonomy-prompt";
import { InstallHealthBanner } from "./install-health-banner";
import { FeedbackCard } from "@/components/support/feedback-card";
import { FEEDBACK_CARD_KEY } from "@/lib/feedback";
import { SupportNudgeSlot } from "./support-nudge-slot";
import { startScheduler, tickScheduler } from "@/lib/scheduler";
import { redirect } from "next/navigation";
import { getSetting } from "@/lib/settings-store";
import { LISTED_TOOL_COUNT } from "@/lib/connection-coverage";
import { summariseLatestScore } from "@/lib/latest-score";
import { FreshnessBadge } from "@/components/ui/freshness-badge";
import { rowScope } from "@/lib/client-scope";
import { isActionRequest } from "@/lib/action-guard";

const priorityVariant: Record<
  string,
  "destructive" | "default" | "secondary" | "outline"
> = {
  high: "destructive",
  medium: "default",
  low: "secondary",
};

function greetingForHour(hour: number) {
  if (hour < 5) return "Working late";
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

export default async function DashboardPage() {
  // The background runners live in the scheduler now (src/lib/scheduler.ts),
  // on a real interval, so they keep running whether or not anyone opens
  // this page. Previously all six hung off exactly this spot, which meant
  // rank checks, monitoring, alerts and scheduled reports quietly stopped
  // the moment nobody loaded the dashboard.
  //
  // We still nudge it here: it costs nothing when everything is current,
  // and it makes a just-restarted process catch up on this render rather
  // than waiting for the next tick.
  //
  // try/catch AND .catch() because a synchronous throw (native module
  // fails to load, DB binding missing on a half-built install) escapes
  // the await chain entirely and would 500 the dashboard. The dashboard
  // MUST always render so users can see what's wrong.
  //
  // Not while answering an action: the jobs would inherit that request and
  // be refused the clients of whoever pressed the button.
  try {
    if (!(await isActionRequest())) {
      startScheduler();
      tickScheduler().catch(() => {});
    }
  } catch {}

  const ownClients = await rowScope(clients.id);
  const ownTasks = await rowScope(tasks.clientId);
  const ownAudits = await rowScope(audits.clientId);

  const [{ value: clientCount }] = await db
    .select({ value: count() })
    .from(clients)
    .where(ownClients);

  const [{ value: openTaskCount }] = await db
    .select({ value: count() })
    .from(tasks)
    .where(and(inArray(tasks.status, OPEN_TASK_STATUSES), ownTasks));

  const [{ value: auditCount }] = await db
    .select({ value: count() })
    .from(audits)
    .where(ownAudits);

  const recentAudits = await db
    .select({
      id: audits.id,
      score: audits.score,
      issuesCount: audits.issuesCount,
      status: audits.status,
      completedAt: audits.completedAt,
      createdAt: audits.createdAt,
      clientId: audits.clientId,
      clientName: clients.name,
    })
    .from(audits)
    .leftJoin(clients, eq(audits.clientId, clients.id))
    .where(ownAudits)
    .orderBy(desc(audits.createdAt))
    .limit(5);

  // Wider window for the trend chart — 30 most recent completed audits
  // (across clients) so the line has enough points to be meaningful.
  const trendAudits = await db
    .select({
      score: audits.score,
      completedAt: audits.completedAt,
      createdAt: audits.createdAt,
      clientId: audits.clientId,
      clientName: clients.name,
    })
    .from(audits)
    .leftJoin(clients, eq(audits.clientId, clients.id))
    .where(and(eq(audits.status, "completed"), eq(audits.kind, "crawler"), ownAudits))
    .orderBy(desc(audits.createdAt))
    .limit(30);

  const priorityTasks = await db
    .select({
      id: tasks.id,
      title: tasks.title,
      priority: tasks.priority,
      clientId: tasks.clientId,
      clientName: clients.name,
    })
    .from(tasks)
    .leftJoin(clients, eq(tasks.clientId, clients.id))
    .where(and(eq(tasks.status, "todo"), ownTasks))
    .orderBy(desc(tasks.createdAt))
    .limit(6);

  // A member who has no client yet is not a new install.
  const isFresh = clientCount === 0 && !ownClients;
  const greeting = greetingForHour(new Date().getHours());

  // First-run gate. A genuinely fresh workspace lands on /welcome where
  // the stepper makes the next action obvious. Once the user clicks
  // "Skip & explore" (or completes any step that creates a client / AI
  // provider), the dismissed_at flag is set and they never see the gate
  // again. Re-running /welcome any time via the nav still works.
  if (isFresh) {
    const dismissedAt = await getSetting<string>("onboarding.dismissed_at").catch(() => null);
    if (!dismissedAt) {
      redirect("/welcome");
    }
  }

  // One client's score, that client's name, and the change against that
  // same client's previous audit. See latest-score.ts for why.
  const latest = summariseLatestScore(trendAudits);
  const latestScore = latest?.score ?? null;
  const scoreDelta = latest?.delta ?? null;
  const scoreTimeline = latest?.timeline ?? [];

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* HERO — wrapped in a card for visual containment. Shows fresh
          welcome or returning-user greeting. Returning users also see
          a latest-audit summary card on the right. */}
      <section className="grid gap-6 rounded-xl border border-border bg-card p-6 shadow lg:grid-cols-[1fr_auto] lg:items-end">
        <div className="space-y-3">
          <div className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="size-1.5 rounded-full bg-emerald-400" />
            Local · single-user · everything on this machine
          </div>
          <h1 className="text-3xl font-bold leading-tight tracking-tight text-foreground">
            {isFresh
              ? "Welcome. Let's set up your first 5 minutes."
              : `${greeting}, here's what needs attention today.`}
          </h1>
          {isFresh && (
            <p className="max-w-2xl text-sm text-muted-foreground">
              Paste a URL and get a full technical audit in about a minute — no API
              keys, no signup, nothing to configure. Rank tracking, content tools and
              AI features are all here too, and you can turn them on once you&apos;ve
              seen the audit.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            {isFresh ? (
              <>
                {/* Lead with the thing that produces a result, not the
                    thing that asks for a credential. Audits need no AI
                    key, so a first-time user can see real output before
                    deciding whether to configure anything. */}
                <Link href="/clients/new" className={buttonVariants()}>
                  Add your first site
                </Link>
                <Link
                  href="/settings#ai"
                  className="inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  Or connect an AI provider
                  <ArrowUpRight className="size-3.5" />
                </Link>
              </>
            ) : (
              <>
                <Link href="/clients/new" className={buttonVariants()}>
                  Add a client
                </Link>
                <Link
                  href="/clients"
                  className="inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  View clients
                  <ArrowUpRight className="size-3.5" />
                </Link>
              </>
            )}
          </div>
        </div>

        {!isFresh && (
          <div className="flex items-center gap-4 rounded-lg border border-border bg-muted/30 p-4">
            <ScoreGauge score={latestScore} />
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                <span>Latest audit</span>
                <FreshnessBadge
                  capturedAt={latest?.at ?? null}
                  source="Audit"
                />
              </div>
              <div className="text-sm font-medium text-foreground">
                {latest?.clientName ?? "—"}
              </div>
              {scoreDelta !== null ? (
                <div
                  className={`inline-flex items-center gap-1 text-xs font-medium tabular-nums ${
                    scoreDelta > 0
                      ? "text-emerald-300"
                      : scoreDelta < 0
                        ? "text-rose-300"
                        : "text-muted-foreground"
                    }`}
                  >
                    {scoreDelta > 0 ? "+" : ""}
                    {scoreDelta} vs previous
                  </div>
                ) : (
                  <div className="text-[11px] text-muted-foreground">
                    First measurement
                  </div>
                )}
              </div>
            </div>
          )}
      </section>

      {/* STATS — hidden on fresh state (all-zero cards look bad).
          Returning users see a clean 4-column row of 4 cards. */}
      {!isFresh && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            className="animate-page-enter stagger-1"
            label="Open tasks"
            value={openTaskCount}
            accent="violet"
            icon={ListChecks}
            hint={
              openTaskCount > 0 ? "Sorted by priority below" : "All caught up"
            }
          />
          <StatCard
            className="animate-page-enter stagger-2"
            label="Clients"
            value={clientCount}
            accent="cyan"
            icon={Users}
            hint="Active"
          />
          <StatCard
            className="animate-page-enter stagger-3"
            label="Audits run"
            value={auditCount}
            accent="amber"
            icon={ClipboardList}
            hint={auditCount > 0 ? "Across all clients" : "Run your first"}
          />
          <StatCard
            className="animate-page-enter stagger-4"
            label="Latest score"
            value={latestScore ?? "—"}
            accent="emerald"
            icon={Sparkles}
            // The one number on this row that isn't a count of our own
            // rows. It's derived from what our crawler saw, so it can
            // disagree with what Google last indexed — worth saying,
            // because this is the figure that ends up in client reports.
            source="crawl"
            hint={
              latest ? (latest.clientName ?? "Latest audit") : "Run an audit first"
            }
            spark={scoreTimeline.length > 1 ? scoreTimeline : undefined}
            delta={
              scoreDelta !== null
                ? { value: scoreDelta, label: "vs previous" }
                : undefined
            }
          />
        </div>
      )}

      {/* Above the autonomy prompt, because asking someone to let the
          agent write to their site is the wrong question while the
          connection to that site is broken — which it was here, for 68
          days, with the app noticing every six hours and telling nobody.
          Renders nothing when there is nothing wrong. */}
      <Suspense fallback={null}>
        <InstallHealthBanner />
      </Suspense>

      {/* Asked once, above everything, because it decides whether the
          rest of the agent's work reaches the site at all. Renders
          nothing once answered, and nothing at all before the first
          client exists. */}
      <Suspense fallback={null}>
        <AutonomyPrompt />
      </Suspense>

      {/* The maintainer's support card. Below the autonomy prompt because
          that one is about the user's own site and this one is not, and
          above the fold only once the tool has run real work for them.
          Dashboard only — never the client portal, a report or an invoice. */}
      <Suspense fallback={null}>
        <SupportNudgeSlot auditsRun={auditCount} />
      </Suspense>

      {/* Once someone has used it enough to have an opinion. Closing it is
          for good; the profile menu keeps the same form. */}
      {!isFresh && !(await getSetting(FEEDBACK_CARD_KEY)) && <FeedbackCard />}

      {/* GET STARTED — two-column on fresh state (checklist + features),
          single column once user has clients (checklist auto-hides when done). */}
      {isFresh ? (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <Suspense fallback={null}>
              <OnboardingChecklistPanel />
            </Suspense>
          </div>
          <FeatureHighlights />
        </div>
      ) : (
        <Suspense fallback={null}>
          <OnboardingChecklistPanel />
        </Suspense>
      )}

      {/* MORNING BRIEFING — what changed in last 24h across portfolio */}
      {!isFresh && (
        <Suspense fallback={<DashboardPanelSkeleton lines={4} />}>
          <MorningBriefing />
        </Suspense>
      )}

      {/* AGENCY WEEK IN REVIEW — aggregate activity across all clients */}
      {!isFresh && (
        <Suspense fallback={<DashboardPanelSkeleton lines={3} />}>
          <AgencyWeekInReview />
        </Suspense>
      )}

      {/* REAL GOOGLE DATA — only renders if any client has Google linked */}
      <Suspense fallback={<DashboardPanelSkeleton lines={5} />}>
        <PortfolioTrafficPanel />
      </Suspense>
      <Suspense fallback={<DashboardPanelSkeleton lines={3} />}>
        <PortfolioQuickWinsPanel />
      </Suspense>

      {/* PRIORITY TASKS + RECENT AUDITS — returning users only.
          (Fresh state skips this; the onboarding checklist + bento are enough.) */}
      {!isFresh && (
        <div className="grid gap-4 lg:grid-cols-5">
          {priorityTasks.length > 0 && (
            <section className="rounded-lg border border-border bg-card lg:col-span-3">
              <header className="flex items-center justify-between border-b border-border px-4 py-3">
                <div>
                  <h2 className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
                    <Sparkles className="size-3.5 text-violet-300" />
                    Priority tasks
                  </h2>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    Auto-generated from audits and niche templates
                  </p>
                </div>
                <Link
                  href="/tasks"
                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  View all
                  <ArrowUpRight className="size-3" />
                </Link>
              </header>
              <ul className="divide-y divide-border">
                {priorityTasks.map((t) => (
                  <li
                    key={t.id}
                    className="group flex items-start justify-between gap-4 px-4 py-2.5 transition-colors hover:bg-accent"
                  >
                    <div className="space-y-0.5">
                      <div className="text-[13px] font-medium leading-snug text-foreground">
                        {t.title}
                      </div>
                      {t.clientName && t.clientId && (
                        <Link
                          href={`/clients/${t.clientId}`}
                          className="text-[11px] text-muted-foreground hover:text-foreground hover:underline"
                        >
                          {t.clientName}
                        </Link>
                      )}
                    </div>
                    <Badge
                      variant={priorityVariant[t.priority]}
                      className="shrink-0 capitalize"
                    >
                      {t.priority}
                    </Badge>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {recentAudits.length > 0 && (
            <section className="rounded-lg border border-border bg-card lg:col-span-2">
              <header className="flex items-center justify-between border-b border-border px-4 py-3">
                <div>
                  <h2 className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
                    <ClipboardList className="size-3.5 text-violet-300" />
                    Recent audits
                  </h2>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    Last 5 across all clients
                  </p>
                </div>
                <Link
                  href="/clients"
                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  Clients
                  <ArrowUpRight className="size-3" />
                </Link>
              </header>
              <ul className="divide-y divide-border">
                {recentAudits.map((a) => (
                  <li
                    key={a.id}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px] transition-colors hover:bg-accent"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <Link
                        href={`/audits/${a.id}`}
                        className="block truncate font-medium text-foreground hover:underline"
                      >
                        {a.clientName ?? `Client ${a.clientId}`}
                      </Link>
                      <div className="text-[11px] text-muted-foreground">
                        {(a.completedAt ?? a.createdAt).toLocaleDateString()} ·{" "}
                        {a.issuesCount} issues
                      </div>
                    </div>
                    <ScoreBadge score={a.score} />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      {/* Score trend chart — shadcn-admin-style area chart of recent audits */}
      {!isFresh && trendAudits.length >= 2 && (
        <section className="rounded-xl border border-border bg-card p-6 shadow">
          <header className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-lg font-semibold tracking-tight text-foreground">
                Audit score trend
              </h2>
              <p className="text-sm text-muted-foreground">
                Last {trendAudits.length} completed audits across all clients.
              </p>
            </div>
          </header>
          <AreaChart
            data={[...trendAudits]
              .reverse()
              // audits.score is nullable and the query filters only on
              // status, so a completed audit without a score plotted as
              // 0 — a dive to the floor of the chart, which reads as a
              // site that collapsed. Both completion paths do set a
              // score today, so this is a guard, not a live fix. Drop
              // the point instead of inventing one, the same choice the
              // pagesCrawled comment in schema.ts explains.
              .filter((a) => a.score !== null)
              .map((a, i) => ({
                name: (a.completedAt ?? a.createdAt).toLocaleDateString(
                  undefined,
                  { month: "short", day: "numeric" },
                ),
                value: a.score as number,
                _idx: i,
              }))}
            colorClass="text-violet-500"
            height={220}
            formatValue="score"
          />
        </section>
      )}

      {/* Bento quick-actions — one tile per workflow */}
      <BentoQuickActions />
    </div>
  );
}

function ScoreBadge({ score }: { score: number | null }) {
  let cls = "border-border bg-muted text-muted-foreground";
  if (score !== null) {
    if (score >= 80) cls = "border-emerald-500/30 bg-emerald-500/10 text-emerald-300";
    else if (score >= 50) cls = "border-amber-500/30 bg-amber-500/10 text-amber-300";
    else cls = "border-rose-500/30 bg-rose-500/10 text-rose-300";
  }
  return (
    <span
      className={`inline-flex h-8 w-10 items-center justify-center rounded-md border text-[13px] font-semibold tabular-nums ${cls}`}
    >
      {score ?? "—"}
    </span>
  );
}

type BentoTile = {
  href: string;
  title: string;
  desc: string;
  icon: LucideIcon;
  iconColor: string;
  /** Optional col / row span for the asymmetric Bento layout */
  className?: string;
};

const BENTO_TILES: BentoTile[] = [
  {
    href: "/audits",
    title: "Run an audit",
    desc: "30 SEO checks, severity-classified, AI-summarized.",
    icon: ClipboardList,
    iconColor: "text-violet-300",
    className: "md:col-span-2 md:row-span-2",
  },
  {
    href: "/keywords",
    title: "Track keywords",
    desc: "Daily ranks, free browser mode.",
    icon: Search,
    iconColor: "text-cyan-300",
  },
  {
    href: "/reports",
    title: "Generate report",
    desc: "PDF, white-label, AI summary.",
    icon: FileDown,
    iconColor: "text-amber-300",
  },
  {
    href: "/agent",
    title: "AI agent",
    desc: "Auto-detects issues + applies fixes via WP bridge.",
    icon: Bot,
    iconColor: "text-fuchsia-300",
    className: "md:col-span-2",
  },
  {
    href: "/backlinks",
    title: "Backlinks",
    desc: "GSC + Common Crawl, lost-link recovery.",
    icon: Link2,
    iconColor: "text-emerald-300",
  },
  {
    href: "/tools",
    title: "All tools",
    desc: `${LISTED_TOOL_COUNT} tools in one searchable grid.`,
    icon: Wrench,
    iconColor: "text-rose-300",
  },
];

function BentoQuickActions() {
  return (
    <section>
      <h2 className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        Quick actions
      </h2>
      <div className="grid auto-rows-[110px] grid-cols-2 gap-3 md:grid-cols-4">
        {BENTO_TILES.map((tile) => {
          const Icon = tile.icon;
          return (
            <Link
              key={tile.href}
              href={tile.href}
              className={`group relative flex flex-col justify-between rounded-lg border border-border bg-card p-4 transition-colors hover:border-border/80 hover:bg-accent ${tile.className ?? ""}`}
            >
              <Icon className={`size-4 ${tile.iconColor}`} />
              <div>
                <div className="text-[13px] font-semibold text-foreground">
                  {tile.title}
                </div>
                <div className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                  {tile.desc}
                </div>
              </div>
              <ArrowUpRight className="absolute right-3 top-3 size-3 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </Link>
          );
        })}
      </div>
    </section>
  );
}

/**
 * "What you'll unlock" side panel shown on the fresh dashboard. Replaces
 * the old wordy WelcomeTour with a tighter visual: feature pills + the
 * tool count, anchoring the page right-hand column.
 */
function FeatureHighlights() {
  const highlights = [
    { icon: ClipboardList, label: "30+ audit checks", tone: "text-violet-400" },
    { icon: Search, label: "Daily rank tracker", tone: "text-cyan-400" },
    { icon: FileDown, label: "White-label reports", tone: "text-amber-400" },
    { icon: Bot, label: "AI agent + chat", tone: "text-fuchsia-400" },
    { icon: Link2, label: "Backlink monitor", tone: "text-emerald-400" },
    { icon: Wrench, label: `${LISTED_TOOL_COUNT} tools`, tone: "text-rose-400" },
  ];
  return (
    <aside className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5 shadow">
      <div>
        <div className="text-xs font-medium uppercase tracking-wider text-violet-400">
          What you&apos;ll unlock
        </div>
        <h3 className="mt-1 text-base font-semibold text-foreground">
          The full SEO stack, free
        </h3>
        <p className="mt-1 text-xs text-muted-foreground">
          No subscription. Everything runs on this machine.
        </p>
      </div>
      <ul className="space-y-1.5">
        {highlights.map(({ icon: Icon, label, tone }) => (
          <li
            key={label}
            className="flex items-center gap-2 rounded-md bg-muted/30 px-2.5 py-1.5 text-sm text-foreground"
          >
            <Icon className={`size-3.5 ${tone}`} />
            <span>{label}</span>
          </li>
        ))}
      </ul>
      <div className="mt-auto space-y-3">
        <div className="rounded-md border border-violet-500/30 bg-violet-500/5 p-3">
          <div className="text-xs font-medium text-violet-300">No paid APIs</div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Browser mode + free Google APIs cover everything. BYO key only if
            you want premium SERP data.
          </p>
        </div>
        {/* Maintainer credit — subtle, links to source + support */}
        <MaintainerCredit variant="inline" />
      </div>
    </aside>
  );
}

function DashboardPanelSkeleton({ lines = 3 }: { lines?: number }) {
  return (
    <section className="rounded-2xl border border-border bg-card/40 p-5">
      <Skeleton.Line className="w-40" />
      <div className="mt-4">
        <Skeleton.Lines count={lines} />
      </div>
    </section>
  );
}
