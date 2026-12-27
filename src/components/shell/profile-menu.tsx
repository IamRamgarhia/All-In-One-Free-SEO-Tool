"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Settings,
  HelpCircle,
  RefreshCw,
  Info,
  LogOut,
  ExternalLink,
  Heart,
  MessageSquarePlus,
  Users2,
} from "lucide-react";
import { OPEN_FEEDBACK } from "@/lib/feedback";
import { REPO_URL } from "@/lib/repo";
import { ModeToggle } from "./mode-toggle";

type AuthStatus = {
  enabled: boolean;
  mode: "accounts" | "password" | "open";
  user: { id: number; name: string | null; email: string; role: string } | null;
};

const ROLE_LABEL: Record<string, string> = {
  owner: "Owner",
  manager: "Manager",
  member: "Member",
  viewer: "Client viewer",
};

/**
 * Profile dropdown — replaces the previous static "P" avatar that did
 * nothing on click. Hosts Settings, About, Update, Help, Team, and (when
 * there is anything to sign out of) Sign out.
 *
 * It also now hosts the two things that used to sit in the top bar as
 * permanent chrome: the guided/pro toggle and the AI spend figure.
 * Both are about YOU and YOUR INSTALL rather than about whatever page
 * you are on, and neither is touched often — a preference set once and
 * a number you glance at. They were taking fixed width above every
 * screen, including a client page where the heading underneath is about
 * one specific client.
 */
export function ProfileMenu({
  mode,
  aiUsage,
}: {
  /** Current UI mode, for the toggle moved in from the top bar. */
  mode?: "guided" | "pro";
  /**
   * The AI spend pill, passed as a rendered node.
   *
   * It is an async SERVER component and this is a client component, so
   * it cannot be imported here — but a server parent can render it and
   * hand it down. That keeps one implementation of the figure instead
   * of a second copy that formats the same number differently.
   */
  aiUsage?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<AuthStatus | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  // Who am I, and is there anything to sign out of? On a solo install
  // the answer is "nobody" and "no", and the menu says so rather than
  // offering a Sign out button that would do nothing.
  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/status", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: AuthStatus) => {
        if (!cancelled) setStatus(j);
      })
      .catch(() => {
        if (!cancelled) setStatus(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const authEnabled = Boolean(status?.enabled);
  const me = status?.user ?? null;
  const initial = (me?.name || me?.email || "P").trim().charAt(0).toUpperCase();

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open]);

  async function signOut() {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    // A full page load, deliberately — not router.push.
    //
    // Next 16.4 added a lint rule against this, and it is right about
    // ordinary navigation. Signing out is not ordinary: the router keeps
    // the client-side RSC cache, which holds everything rendered while
    // the user was signed in. Pushing to /login would clear the cookie
    // and leave that data a Back button away.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = "/login";
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label="Profile menu"
        className="relative grid size-8 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-foreground"
      >
        <span className="relative">{initial}</span>
      </button>

      {open && (
        <div className="absolute right-0 top-10 z-50 w-60 overflow-hidden rounded-xl border border-white/10 bg-card/95 shadow-2xl backdrop-blur-xl">
          <div className="border-b border-white/[0.06] px-4 py-3">
            <p className="truncate text-xs font-semibold">
              {me?.name || me?.email || "SEO Tool"}
            </p>
            <p className="truncate text-[10px] text-muted-foreground">
              {me
                ? `${me.email} · ${ROLE_LABEL[me.role] ?? me.role}`
                : status?.mode === "password"
                  ? "Shared password"
                  : "Local · single-user"}
            </p>
          </div>
          {(mode || aiUsage) && (
            <div className="space-y-2 border-b border-white/[0.06] px-3 py-3">
              {mode && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-muted-foreground">
                    Detail level
                  </span>
                  <ModeToggle mode={mode} />
                </div>
              )}
              {aiUsage && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-muted-foreground">
                    AI spend this month
                  </span>
                  {aiUsage}
                </div>
              )}
            </div>
          )}
          <div className="flex flex-col py-1">
            <Link
              href="/settings/team"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2 px-3 py-2 text-xs hover:bg-white/5"
            >
              <Users2 className="size-3.5 text-muted-foreground" />
              {me ? "Team" : "Set up team accounts"}
            </Link>
            <Link
              href="/settings"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2 px-3 py-2 text-xs hover:bg-white/5"
            >
              <Settings className="size-3.5 text-muted-foreground" />
              Settings
            </Link>
            <Link
              href="/settings#ai"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2 px-3 py-2 text-xs hover:bg-white/5"
            >
              <Settings className="size-3.5 text-muted-foreground" />
              AI provider keys
            </Link>
            <Link
              href="/settings#update"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2 px-3 py-2 text-xs hover:bg-white/5"
            >
              <RefreshCw className="size-3.5 text-muted-foreground" />
              Check for updates
            </Link>
            <Link
              href="/settings/health"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2 px-3 py-2 text-xs hover:bg-white/5"
            >
              <Settings className="size-3.5 text-muted-foreground" />
              System health
            </Link>
            <Link
              href="/settings/errors"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2 px-3 py-2 text-xs hover:bg-white/5"
            >
              <Settings className="size-3.5 text-muted-foreground" />
              Error log
            </Link>
            <Link
              href="/settings/backup"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2 px-3 py-2 text-xs hover:bg-white/5"
            >
              <Settings className="size-3.5 text-muted-foreground" />
              Backup &amp; restore
            </Link>
            <Link
              href="/seo-chat/capabilities"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2 px-3 py-2 text-xs hover:bg-white/5"
            >
              <HelpCircle className="size-3.5 text-muted-foreground" />
              What the AI chat can do
            </Link>
            <Link
              href="/automations/overview"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2 px-3 py-2 text-xs hover:bg-white/5"
            >
              <Info className="size-3.5 text-muted-foreground" />
              What&apos;s automated
            </Link>
            <div className="my-1 border-t border-white/[0.06]" />
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                window.dispatchEvent(new Event(OPEN_FEEDBACK));
              }}
              className="flex items-center gap-2 px-3 py-2 text-left text-xs hover:bg-white/5"
            >
              <MessageSquarePlus className="size-3.5 text-muted-foreground" />
              Report or suggest something
            </button>
            <Link
              href="/about"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2 px-3 py-2 text-xs hover:bg-white/5"
            >
              <Heart className="size-3.5 text-muted-foreground" />
              About &amp; support the developer
            </Link>
            <a
              href={REPO_URL}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-2 px-3 py-2 text-xs hover:bg-white/5"
            >
              <ExternalLink className="size-3.5 text-muted-foreground" />
              GitHub repo
            </a>
            {authEnabled && (
              <button
                type="button"
                onClick={signOut}
                className="flex items-center gap-2 px-3 py-2 text-xs text-rose-300 hover:bg-rose-500/10"
              >
                <LogOut className="size-3.5" />
                {me ? "Sign out" : "Sign out (clears password cookie)"}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
