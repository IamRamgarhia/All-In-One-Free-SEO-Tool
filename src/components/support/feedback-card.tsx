"use client";

import { useState, useTransition } from "react";
import { MessageSquarePlus, X } from "lucide-react";
import { hideFeedbackCard } from "@/app/feedback-actions";
import { OPEN_FEEDBACK } from "@/lib/feedback";
import { REPO_ISSUES_URL } from "@/lib/repo";

/** Asks for feedback on the dashboard until it is closed, then never again. */
export function FeedbackCard() {
  const [gone, setGone] = useState(false);
  const [, startTransition] = useTransition();
  if (gone) return null;

  return (
    <section
      aria-label="Help improve this tool"
      className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-4 text-sm"
    >
      <MessageSquarePlus className="size-5 shrink-0 text-primary" aria-hidden />
      <div className="min-w-0 flex-1 basis-64">
        <p className="font-semibold">What should we fix or add next?</p>
        <p className="text-xs text-muted-foreground">
          Tell us anything, from a typo to a whole new tool. We read every message
          when we plan the next update.
        </p>
      </div>
      <button
        type="button"
        onClick={() => window.dispatchEvent(new Event(OPEN_FEEDBACK))}
        className="inline-flex h-8 items-center rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90"
      >
        Tell us
      </button>
      <a
        href={REPO_ISSUES_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
      >
        See what others asked for
      </a>
      <button
        type="button"
        aria-label="Close and don't show this again"
        title="Close. You can still find this in the profile menu."
        onClick={() => {
          setGone(true);
          startTransition(() => {
            void hideFeedbackCard();
          });
        }}
        className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        <X className="size-4" />
      </button>
    </section>
  );
}
