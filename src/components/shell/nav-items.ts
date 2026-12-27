/**
 * Shared navigation data for the desktop sidebar AND the mobile drawer.
 *
 * The mobile drawer used to carry its own hardcoded list of 11 links —
 * out of ~226 routes, eight of them sharing a single generic icon — so
 * phone users could reach a tenth of the app, and the two lists were
 * free to drift apart with nothing to catch it. CLAUDE.md notes most
 * SEOs check rankings on a phone, which made that the wrong place to
 * cut corners.
 *
 * One definition, two renderers.
 */

import {
  ExternalLink,
  Activity,
  Bot,
  Building,
  ClipboardList,
  FileDown,
  FileSignature,
  FileStack,
  Gauge,
  GitCompare,
  GitMerge,
  Globe,
  Heart,
  BookOpen,
  GraduationCap,
  History,
  ImageIcon,
  Inbox,
  LayoutDashboard,
  Link2,
  ListChecks,
  MapPin,
  Network,
  Newspaper,
  Plug,
  Receipt,
  ScanText,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  Target,
  Users,
  Wand2,
  Workflow,
  Wrench,
  MessageSquare,
  type LucideIcon,
} from "lucide-react";
import { toolReadiness } from "@/lib/tool-readiness";
import { NO_SOURCES, isHiddenSearchTool, missingAccount, type ConnectedSources } from "@/lib/tool-needs";

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  /**
   * Items marked `guided: true` are visible in Guided mode (the default
   * for new users). Items without the flag are Pro-only — they still
   * exist and are reachable by direct URL or via /tools, but the
   * sidebar hides them so beginners aren't drowning in 80 leaf nodes.
   *
   * The "Show all tools" footer toggle flips ui.mode from guided to pro
   * (or back). Settings → UI mode is the explicit knob.
   */
  guided?: boolean;
  /**
   * Opens in a new tab and is never treated as the current page.
   *
   * Exists for one entry: content writing moved out of this app into
   * BlogPilot. Silently deleting the Content section would have left
   * people hunting for a feature that used to be there, so it points at
   * where the feature went instead.
   */
  external?: boolean;
};

export type NavGroup = {
  id: string;
  title: string;
  /** Pinned groups are always visible and not collapsible. */
  pinned?: boolean;
  /** Setup pages: never moved to "needs AI", they are how you connect it. */
  pinnedItemsStay?: boolean;
  /** Default-expanded if true; otherwise collapsed by default. */
  defaultOpen?: boolean;
  items: NavItem[];
};


export const NAV_GROUPS: NavGroup[] = [
  {
    id: "essentials",
    title: "Essentials",
    pinned: true,
    items: [
      { href: "/", label: "Dashboard", icon: LayoutDashboard, guided: true },
      { href: "/clients", label: "Clients", icon: Users, guided: true },
      { href: "/audits", label: "Audits", icon: ClipboardList, guided: true },
      { href: "/tasks", label: "Tasks", icon: ListChecks, guided: true },
      { href: "/reports", label: "Reports", icon: FileDown, guided: true },
      { href: "/tools", label: "All tools", icon: Wrench, guided: true },
      { href: "/use-with-claude", label: "Use with Claude", icon: MessageSquare, guided: true },
      { href: "/seo-chat", label: "SEO chat", icon: Bot, guided: true },
    ],
  },
  {
    id: "everyday",
    title: "Everyday",
    defaultOpen: false,
    items: [
      { href: "/morning", label: "Morning briefing", icon: Activity, guided: true },
      { href: "/digest", label: "Weekly digest", icon: Send },
      { href: "/grader", label: "Instant audit", icon: Sparkles, guided: true },
      { href: "/leads", label: "Leads", icon: Inbox, guided: true },
      { href: "/agent", label: "AI agent", icon: Bot },
      // Guided, because "what is this thing doing to my sites while I'm
      // not looking" is a question a beginner needs answered more
      // urgently than an expert does — and the answer, including the
      // undo button, is on this page.
      { href: "/agent/autopilot", label: "Autopilot", icon: ShieldCheck, guided: true },
      { href: "/capacity", label: "Capacity", icon: Gauge },
      { href: "/activity", label: "Activity log", icon: History },
    ],
  },
  {
    id: "content",
    title: "Content",
    items: [
      // Writing lives in BlogPilot now — its own tool, MIT, self-hosted.
      // This app does technical SEO and applies fixes; drafting articles
      // is a different job with a different shape, and doing both badly
      // helped nobody.
      {
        href: "https://github.com/IamRamgarhia/BlogPilot-Open-Source-AI-SEO-Content-Studio",
        label: "Writing → BlogPilot",
        icon: ExternalLink,
        guided: true,
        external: true,
      },
      { href: "/title-tests", label: "Title A/B tests", icon: Wand2 },
      { href: "/meta-rewrite", label: "Meta rewrite batch", icon: Wand2 },
    ],
  },
  {
    id: "keywords",
    title: "Keywords & ranks",
    items: [
      { href: "/keywords", label: "Tracked keywords", icon: Search, guided: true },
      { href: "/cannibalization", label: "Cannibalization", icon: GitMerge },
      { href: "/cwv", label: "Core Web Vitals", icon: Gauge },
      { href: "/serp-scans", label: "SERP scans archive", icon: Globe },
      // Branded vs non-branded splits Search Console queries by brand
      // intent. It lived under a "Paid ads" group, which is where nobody
      // looking for a Search Console report would ever think to look.
      { href: "/tools/branded-split", label: "Branded vs non-branded", icon: Target },
    ],
  },
  {
    id: "backlinks",
    title: "Backlinks & outreach",
    items: [
      { href: "/backlinks", label: "Backlinks", icon: Link2, guided: true },
      { href: "/link-building", label: "Link building", icon: Link2 },
      { href: "/outreach", label: "Outreach", icon: Send },
      { href: "/broken-links", label: "Broken links", icon: Link2 },
    ],
  },
  {
    id: "local",
    title: "Local SEO",
    items: [
      { href: "/gbp", label: "Google Business Profile", icon: Building, guided: true },
      { href: "/citations", label: "Citations", icon: MapPin },
      { href: "/local-rank", label: "Local rank tracker", icon: MapPin },
      { href: "/local-grid", label: "Local rank heatmap", icon: MapPin },
    ],
  },
  {
    id: "competitors",
    title: "Competitors & brand",
    items: [
      { href: "/competitors", label: "Competitors", icon: Network },
      { href: "/brand-monitor", label: "Brand visibility", icon: Network },
      { href: "/compare", label: "Site compare", icon: GitCompare },
    ],
  },
  {
    id: "ai-visibility",
    title: "AI visibility",
    items: [
      { href: "/ai-visibility", label: "AI visibility tracker", icon: Sparkles },
      { href: "/chats", label: "AI chat history", icon: Bot },
    ],
  },
  {
    id: "monitoring",
    title: "Monitoring + history",
    items: [
      { href: "/monitor", label: "Page monitor", icon: Activity },
      { href: "/snapshots", label: "Snapshots", icon: ImageIcon },
      { href: "/history", label: "Tool run history", icon: History },
      { href: "/algorithm-updates", label: "Algorithm updates", icon: History },
      { href: "/news", label: "SEO news", icon: Newspaper },
    ],
  },
  {
    id: "imports",
    title: "Imports",
    items: [
      { href: "/import", label: "Import (all sources)", icon: ScanText },
    ],
  },
  {
    id: "deliverables",
    title: "Deliverables",
    items: [
      { href: "/reports/batch", label: "Generate all reports", icon: FileStack, guided: true },
      { href: "/reports/archive", label: "Report archive", icon: FileDown },
      { href: "/automations", label: "Automations", icon: Workflow },
      { href: "/proposals", label: "Proposals", icon: FileSignature, guided: true },
      { href: "/invoices", label: "Invoices", icon: Receipt },
    ],
  },
  {
    id: "account",
    title: "Account",
    pinned: true,
    pinnedItemsStay: true,
    items: [
      { href: "/welcome", label: "Get started", icon: Sparkles, guided: true },
      { href: "/connect", label: "Connect accounts", icon: Plug, guided: true },
      { href: "/settings", label: "Settings", icon: Settings, guided: true },
      { href: "/docs", label: "Docs", icon: BookOpen, guided: true },
      { href: "/learn", label: "Learn", icon: GraduationCap, guided: true },
      { href: "/knowledge", label: "Knowledge hub", icon: GraduationCap },
      { href: "/about", label: "Support & about", icon: Heart, guided: true },
    ],
  },
];

/** Id of the group that holds pages the current setup cannot run. */
export const NEEDS_AI_GROUP_ID = "needs-ai";

/** Id of the group for pages waiting on Search Console and the like. */
export const NEEDS_ACCOUNT_GROUP_ID = "needs-account";

export type NavLayout = {
  /** Always on screen: the first pinned group. */
  main: NavGroup;
  /** Folded behind one "More" row, still in their own groups. */
  more: NavGroup[];
  /** Always on screen, at the foot. */
  account: NavGroup;
};

/**
 * What the menu shows, for one way of connecting.
 *
 * The menu used to list eleven sections at the same weight. Now the
 * daily pages are always visible and everything else sits behind one
 * "More" row. A page that needs AI, on an install where nothing can
 * answer it, moves into its own labelled group inside "More": still
 * reachable, no longer sitting among things that work. It moves back by
 * itself the moment a key is saved or a chat app starts waiting for work.
 *
 * A page that needs an account you have not connected gets the same
 * treatment in its own group. The one thing left out entirely is a page
 * that reads live search results when no search source works: it can only
 * answer with a CAPTCHA. /tools says which those are and how to get them.
 */
export function navLayout({
  aiReady,
  chatApp = false,
  guided = false,
  connected = NO_SOURCES,
}: {
  aiReady: boolean;
  /** A chat app is connected: its page moves up, right under Dashboard. */
  chatApp?: boolean;
  guided?: boolean;
  /** Accounts and search sources that work right now. */
  connected?: ConnectedSources;
}): NavLayout {
  const blocked: NavItem[] = [];
  const noAccount: NavItem[] = [];
  const groups = NAV_GROUPS.map((g) => ({
    ...g,
    items: g.items.filter((it) => {
      if (guided && !it.guided) return false;
      if (!it.external && isHiddenSearchTool(it.href, connected)) return false;
      if (!it.external && missingAccount(it.href, connected)) {
        noAccount.push(it);
        return false;
      }
      // Only what is certainly blocked. "unknown" stays where it is.
      const isBlocked =
        !it.external &&
        !g.pinnedItemsStay &&
        toolReadiness({ href: it.href, hasAiKey: aiReady }).state === "blocked";
      if (isBlocked) blocked.push(it);
      return !isBlocked;
    }),
  }));

  const more = groups.filter((g) => !g.pinned && g.items.length > 0);
  if (noAccount.length > 0) {
    more.push({ id: NEEDS_ACCOUNT_GROUP_ID, title: "Needs an account", items: noAccount });
  }
  if (blocked.length > 0) {
    more.push({ id: NEEDS_AI_GROUP_ID, title: "Needs AI connected", items: blocked });
  }
  const main = groups.find((g) => g.id === "essentials")!;
  if (chatApp) {
    const isChat = (it: NavItem) => it.href === "/use-with-claude";
    const rest = main.items.filter((it) => !isChat(it));
    main.items = [rest[0], ...main.items.filter(isChat), ...rest.slice(1)];
  }
  return {
    main,
    more,
    account: groups.find((g) => g.id === "account")!,
  };
}

/** Every nav item, flattened — used by the mobile drawer's filter. */
export const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);
