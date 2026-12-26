"use client";

import { useTransition } from "react";
import { Loader2, Sparkles, Check } from "lucide-react";
import { PROVIDER_CATALOG } from "@/lib/api-providers";
import { setActiveProvider } from "./key-actions";
import { DefaultModelForm } from "./default-model-form";
import type { ActiveProvider } from "@/lib/api-keys";

const tierTone: Record<"free" | "free-tier" | "paid", string> = {
  free: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30",
  "free-tier": "bg-cyan-500/15 text-cyan-300 ring-cyan-500/30",
  paid: "bg-amber-500/15 text-amber-300 ring-amber-500/30",
};

export function ActiveProviderCard({
  active,
  configured,
  defaultModel,
}: {
  active: string | null;
  configured: Record<string, boolean>;
  /** The model saved in settings, or null for the provider's default. */
  defaultModel?: string | null;
}) {
  const [pending, startTransition] = useTransition();

  const configuredCount = Object.values(configured).filter(Boolean).length;

  if (configuredCount === 0 && active !== "mcp") {
    return (
      <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 px-4 py-3 text-xs text-amber-200">
        Configure at least one provider below — then you can pick one as the
        active model that all AI features (executive summary, chat assistant,
        OCR extraction) will use.
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-violet-500/20 bg-violet-500/[0.05] backdrop-blur">
      <header className="flex items-center gap-2 border-b border-white/5 px-4 py-3">
        <div className="flex size-7 items-center justify-center rounded-md bg-violet-500/15 ring-1 ring-violet-400/30">
          <Sparkles className="size-3.5 text-violet-300" />
        </div>
        <div>
          <div className="text-sm font-semibold">Active AI provider</div>
          <p className="text-[11px] text-muted-foreground">
            All AI features in this app use this one — exec summaries,
            the AI assistant, and OCR extraction. AI visibility tracking is
            the exception (it intentionally calls every configured provider).
          </p>
        </div>
        {pending && (
          <Loader2 className="ml-auto size-3.5 animate-spin text-muted-foreground" />
        )}
      </header>
      <div className="grid gap-2 p-3 md:grid-cols-2 lg:grid-cols-3">
        <button
          type="button"
          disabled={pending}
          onClick={() => startTransition(() => setActiveProvider("mcp"))}
          title="Uses your own Claude or ChatGPT plan while that app is waiting for work. A saved key is the backup."
          className={
            active === "mcp"
              ? "flex items-center gap-2 rounded-xl border border-violet-500/40 bg-violet-500/15 px-3 py-2.5 text-left text-sm ring-1 ring-inset ring-violet-500/30"
              : "flex items-center gap-2 rounded-xl border border-white/5 bg-black/30 px-3 py-2.5 text-left text-sm transition-colors hover:border-violet-500/30 hover:bg-white/[0.04]"
          }
        >
          <span
            className={
              active === "mcp"
                ? "grid size-4 shrink-0 place-items-center rounded-full bg-violet-500 text-violet-50"
                : "size-4 shrink-0 rounded-full border border-white/15"
            }
          >
            {active === "mcp" && <Check className="size-3" />}
          </span>
          <span className="flex-1 font-medium">Your connected chat app</span>
        </button>
        {PROVIDER_CATALOG.map((p) => {
          const isOn = configured[p.id];
          const isActive = active === p.id;
          return (
            <button
              key={p.id}
              type="button"
              disabled={pending}
              onClick={() => {
                if (isOn) {
                  // Configured → switch active provider.
                  startTransition(() =>
                    setActiveProvider(p.id as ActiveProvider),
                  );
                } else {
                  // Not configured → scroll to its key input + focus it
                  // so the user lands directly on the field to fill.
                  const target = document.getElementById(`provider-${p.id}`);
                  if (target) {
                    target.scrollIntoView({
                      behavior: "smooth",
                      block: "center",
                    });
                    // Briefly highlight, then focus the input
                    target.classList.add("ring-2", "ring-violet-500/60");
                    setTimeout(() => {
                      target.classList.remove("ring-2", "ring-violet-500/60");
                    }, 1800);
                    const input = target.querySelector<HTMLInputElement>(
                      'input[type="password"], input[type="text"], input[type="url"]',
                    );
                    if (input) {
                      setTimeout(() => input.focus(), 400);
                    }
                  }
                }
              }}
              className={
                isActive
                  ? "flex items-center gap-2 rounded-xl border border-violet-500/40 bg-violet-500/15 px-3 py-2.5 text-left text-sm ring-1 ring-inset ring-violet-500/30"
                  : isOn
                    ? "flex items-center gap-2 rounded-xl border border-white/5 bg-black/30 px-3 py-2.5 text-left text-sm transition-colors hover:border-violet-500/30 hover:bg-white/[0.04]"
                    : "flex items-center gap-2 rounded-xl border border-violet-500/15 bg-violet-500/[0.03] px-3 py-2.5 text-left text-sm transition-colors hover:border-violet-500/40 hover:bg-violet-500/[0.08] cursor-pointer"
              }
              title={
                !isOn
                  ? `Click to set up ${p.label} (jumps to the key field below)`
                  : isActive
                    ? "Currently the active provider"
                    : `Switch to ${p.label}`
              }
            >
              <span
                className={
                  isActive
                    ? "grid size-4 shrink-0 place-items-center rounded-full bg-violet-500 text-violet-50"
                    : "size-4 shrink-0 rounded-full border border-white/15"
                }
              >
                {isActive && <Check className="size-3" />}
              </span>
              <span className="flex-1 font-medium">{p.label}</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold tracking-wider ring-1 ring-inset ${tierTone[p.tier]}`}
              >
                {p.tier === "free"
                  ? "FREE"
                  : p.tier === "free-tier"
                    ? "FREE TIER"
                    : "PAID"}
              </span>
            </button>
          );
        })}
      </div>

      {/* The answer to "how do I set which model to use". It sits with
          the provider because the two only make sense together. */}
      {active && active !== "mcp" && (
        <DefaultModelForm
          provider={active as ActiveProvider}
          initial={defaultModel ?? null}
        />
      )}
    </div>
  );
}
