"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { motion, LayoutGroup } from "motion/react";
import { Search, PanelLeftClose, PanelLeftOpen, ChevronDown, ChevronRight, MoreHorizontal } from "lucide-react";
import { NAV_GROUPS, navLayout, type NavGroup, type NavItem } from "./nav-items";
import { NO_SOURCES, type ConnectedSources } from "@/lib/tool-needs";
import { useStoredState } from "@/components/use-stored-state";

const COLLAPSED_KEY = "seo:sidebar-collapsed";
/** Stable identity — useSyncExternalStore needs a referentially stable fallback. */
const EMPTY_GROUPS: Record<string, boolean> = {};
const parseCollapsed = (raw: string) => raw === "1";
const parseOpenGroups = (raw: string) =>
  JSON.parse(raw) as Record<string, boolean>;
const OPEN_GROUPS_KEY = "seo:sidebar-open-groups";
/** The "More" row shares the open/closed store with the groups in it. */
const MORE_ID = "more";

function isActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(href + "/");
}

export function Sidebar({
  unreadByHref,
  uiMode = "guided",
  aiReady = false,
  chatApp = false,
  connected = NO_SOURCES,
  version,
}: {
  unreadByHref?: Record<string, number>;
  /** Can this app call a model right now: a key, Ollama, or a waiting chat app. */
  aiReady?: boolean;
  /** A chat app has connected over MCP. */
  chatApp?: boolean;
  /** Accounts and search sources that work: decides what is listed. */
  connected?: ConnectedSources;
  /** "guided" shows the beginner subset; "pro" shows every page. */
  uiMode?: "guided" | "pro";
  /** From package.json. Omitted rather than guessed when unreadable. */
  version?: string | null;
} = {}) {
  const pathname = usePathname();
  // Both read from localStorage via useSyncExternalStore rather than
  // useState + a hydrate effect. The old version rendered the server
  // default, committed it to the DOM, then corrected itself — so a user
  // who kept the sidebar collapsed watched it flash open and snap shut
  // on every single page load.
  const [collapsed, setCollapsedStored] = useStoredState<boolean>(
    COLLAPSED_KEY,
    false,
    parseCollapsed,
  );
  const [storedOpenGroups, setStoredOpenGroups] = useStoredState<
    Record<string, boolean>
  >(OPEN_GROUPS_KEY, EMPTY_GROUPS, parseOpenGroups);
  // Groups auto-opened because they contain the current route, layered
  // over the stored preference. Kept separate so navigating somewhere
  // doesn't silently rewrite what the user chose to leave collapsed.
  const [routeOpened, setRouteOpened] = useState<Record<string, boolean>>({});
  const openGroups = { ...storedOpenGroups, ...routeOpened };
  const unread = unreadByHref ?? {};

  const layout = navLayout({ aiReady, chatApp, connected, guided: uiMode !== "pro" });

  // Keep the section holding the current page open, "More" included, so
  // you can always see where you are. Searched in the full list because a
  // direct link can land on a page guided mode leaves out. Derived during
  // render: it is a pure function of the path.
  const activeGroupId =
    layout.more.find((g) => g.items.some((it) => isActive(pathname, it.href)))?.id ??
    NAV_GROUPS.find(
      (g) => !g.pinned && g.items.some((it) => isActive(pathname, it.href)),
    )?.id;
  if (activeGroupId && !routeOpened[activeGroupId]) {
    setRouteOpened((prev) => ({ ...prev, [activeGroupId]: true, [MORE_ID]: true }));
  }

  function toggle() {
    setCollapsedStored(!collapsed, (v) => (v ? "1" : "0"));
  }

  function toggleGroup(id: string) {
    setStoredOpenGroups({ ...openGroups, [id]: !openGroups[id] }, JSON.stringify);
    // Closing a route-opened group must clear the route override too,
    // or the merge above would immediately re-open it.
    setRouteOpened((prev) => {
      if (!prev[id]) return prev;
      const copy = { ...prev };
      delete copy[id];
      return copy;
    });
  }

  // Trigger the global SearchPalette via its keyboard shortcut. The palette
  // listens for cmd/ctrl+K; we simulate the keypress so we don't have to
  // wire a context.
  function openSearch() {
    const evt = new KeyboardEvent("keydown", {
      key: "k",
      metaKey: true,
      ctrlKey: true,
      bubbles: true,
    });
    document.dispatchEvent(evt);
  }

  return (
    <aside
      className={`hidden shrink-0 border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-150 ease-out md:flex md:flex-col ${
        collapsed ? "w-[60px]" : "w-[260px]"
      }`}
    >
      {/* Workspace header — shadcn-admin style: rounded primary mark
          + app name + role/version line beneath + collapse toggle */}
      <div
        className={`flex h-14 shrink-0 items-center gap-2 border-b border-sidebar-border ${
          collapsed ? "justify-center px-2" : "px-3"
        }`}
      >
        <div className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-sm font-semibold text-primary-foreground">
          S
        </div>
        {!collapsed && (
          <>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold leading-none text-sidebar-foreground">
                SEO Tool
              </div>
              <div className="mt-1 truncate text-xs text-sidebar-foreground/60">
                {version ? `v${version} · local` : "Local"}
              </div>
            </div>
            <button
              type="button"
              onClick={toggle}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
              className="grid size-7 place-items-center rounded-md text-sidebar-foreground/60 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground"
            >
              <PanelLeftClose className="size-4" />
            </button>
          </>
        )}
      </div>

      {collapsed && (
        <div className="flex justify-center py-2">
          <button
            type="button"
            onClick={toggle}
            aria-label="Expand sidebar"
            title="Expand sidebar"
            className="grid size-7 place-items-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <PanelLeftOpen className="size-3.5" />
          </button>
        </div>
      )}

      {/* Top-bar already owns the global search (cmd+K). When the
          sidebar is collapsed we still expose a tiny search affordance
          here so users in compact mode can launch the palette without
          expanding the sidebar first. */}
      {collapsed && (
        <div className="flex justify-center py-2">
          <button
            type="button"
            onClick={openSearch}
            title="Search (⌘K)"
            aria-label="Search"
            className="grid size-9 place-items-center rounded-md text-sidebar-foreground/60 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground"
          >
            <Search className="size-4" />
          </button>
        </div>
      )}

      {/* Nav */}
      <LayoutGroup id="sidebar-nav">
      <nav
        className={`flex-1 overflow-y-auto pb-3 pt-2 ${
          collapsed ? "px-1.5" : "px-2"
        }`}
      >
        <NavList
          items={layout.main.items}
          pathname={pathname}
          unread={unread}
          collapsed={collapsed}
        />

        {/* One row for everything that is not a daily page. In the
            narrow rail it opens the full menu instead: thirty unlabelled
            icons are not a menu. */}
        {layout.more.length > 0 &&
          (collapsed ? (
            <button
              type="button"
              onClick={() => {
                toggle();
                if (!openGroups[MORE_ID]) toggleGroup(MORE_ID);
              }}
              title="More"
              aria-label="More"
              className="mt-1 flex h-9 w-full items-center justify-center rounded-md text-sidebar-foreground/70 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground"
            >
              <MoreHorizontal className="size-4" />
            </button>
          ) : (
            <div className="mt-2 border-t border-sidebar-border pt-2">
              <button
                type="button"
                onClick={() => toggleGroup(MORE_ID)}
                aria-expanded={Boolean(openGroups[MORE_ID])}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground"
              >
                <MoreHorizontal className="size-3.5 shrink-0" />
                <span className="flex-1 text-left">More</span>
                {openGroups[MORE_ID] ? (
                  <ChevronDown className="size-3.5 opacity-60" />
                ) : (
                  <ChevronRight className="size-3.5 opacity-60" />
                )}
              </button>
              {openGroups[MORE_ID] && (
                <div className="mt-1 space-y-0.5 border-l border-sidebar-border pl-2 ml-3.5">
                  {layout.more.map((group) => (
                    <MoreGroup
                      key={group.id}
                      group={group}
                      open={openGroups[group.id] ?? false}
                      onToggle={() => toggleGroup(group.id)}
                      pathname={pathname}
                      unread={unread}
                    />
                  ))}
                </div>
              )}
            </div>
          ))}

        <div className="mt-2 border-t border-sidebar-border pt-2">
          <NavList
            items={layout.account.items}
            pathname={pathname}
            unread={unread}
            collapsed={collapsed}
          />
        </div>
      </nav>
      </LayoutGroup>

      {/* Live status pill — all that is left at the foot of the rail.
          The dot legend, the "Local user" block and the guided/pro
          toggle used to sit above it and now live in the top bar. Two
          of the three were already up there (ProfileMenu, ModeToggle),
          so the rail was carrying a second copy of controls that
          already existed — and a second copy is how they drift. */}
      <div
        className={`flex items-center gap-2 border-t border-sidebar-border py-2 text-xs text-sidebar-foreground/60 ${
          collapsed ? "justify-center px-2" : "px-3"
        }`}
      >
        <span className="size-1.5 rounded-full bg-primary" />
        {!collapsed && <span>Local · everything on this machine</span>}
      </div>
    </aside>
  );
}

function MoreGroup({
  group,
  open,
  onToggle,
  pathname,
  unread,
}: {
  group: NavGroup;
  open: boolean;
  onToggle: () => void;
  pathname: string;
  unread: Record<string, number>;
}) {
  const hasActive = group.items.some((it) => isActive(pathname, it.href));
  return (
    <div>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-[13px] font-medium transition-colors hover:text-sidebar-foreground ${
          open || hasActive ? "text-sidebar-foreground" : "text-sidebar-foreground/70"
        }`}
      >
        {group.title}
        {open ? (
          <ChevronDown className="size-3.5 opacity-60" />
        ) : (
          <ChevronRight className="size-3.5 opacity-60" />
        )}
      </button>
      {open && (
        <NavList items={group.items} pathname={pathname} unread={unread} collapsed={false} />
      )}
    </div>
  );
}

function NavList({
  items,
  pathname,
  unread,
  collapsed,
}: {
  items: NavItem[];
  pathname: string;
  unread: Record<string, number>;
  collapsed: boolean;
}) {
  return (
    <ul className="space-y-0.5">
      {items.map(({ href, label, icon: Icon, external }) => {
        // An external entry is never "the current page", and opening it
        // in this tab would navigate away from the app entirely.
        const active = external ? false : isActive(pathname, href);
        const count = unread[href] ?? 0;
        return (
          <li key={href}>
            <Link
              href={href}
              {...(external ? { target: "_blank", rel: "noreferrer noopener" } : {})}
              title={collapsed ? label : undefined}
              aria-label={collapsed ? label : undefined}
              aria-current={active ? "page" : undefined}
              className={`relative flex items-center rounded-md text-sm transition-colors ${
                collapsed ? "h-9 justify-center" : "gap-2 px-2 py-1.5"
              } ${
                active
                  ? "font-medium text-sidebar-accent-foreground"
                  : "text-sidebar-foreground/70 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground"
              }`}
            >
              {/* Slides between rows via the shared layoutId. */}
              {active && (
                <motion.span
                  layoutId="sidebar-active-pill"
                  className="absolute inset-0 rounded-md bg-sidebar-accent"
                  transition={{ type: "spring", stiffness: 380, damping: 30 }}
                />
              )}
              <Icon
                className={`relative z-10 size-3.5 shrink-0 ${
                  active ? "text-sidebar-primary" : "text-sidebar-foreground/60"
                }`}
              />
              {!collapsed && (
                <span className="relative z-10 flex-1 truncate">{label}</span>
              )}
              {count > 0 &&
                (collapsed ? (
                  <span
                    aria-label={`${count} new`}
                    className="absolute right-1 top-1 z-10 size-1.5 rounded-full bg-primary"
                  />
                ) : (
                  <span className="relative z-10 ml-auto inline-flex h-4 min-w-4 items-center justify-center rounded bg-primary/15 px-1 text-[10px] font-medium text-primary">
                    {count > 9 ? "9+" : count}
                  </span>
                ))}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
