"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, RefreshCw } from "lucide-react";

const PHRASE = "Be the AI behind my SEO tool";

/**
 * Whether the connected chat app is writing for this app right now, and
 * the one sentence that starts it. Connected and waiting are different
 * things, and only the second makes the AI pages work.
 */
export function WorkerStatus({
  listening,
  connected,
}: {
  listening: boolean;
  connected: boolean;
}) {
  const router = useRouter();
  const [checking, startCheck] = useTransition();
  const [copied, setCopied] = useState(false);

  return (
    <div
      className={`space-y-2 rounded-xl border p-3 ${
        listening
          ? "border-emerald-500/30 bg-emerald-500/10"
          : "border-violet-500/30 bg-violet-500/[0.07]"
      }`}
    >
      <p className="text-sm font-medium">
        {listening
          ? "Your chat app is writing for the AI pages"
          : "Use your own Claude app as the AI in here"}
      </p>
      <p className="text-xs leading-relaxed text-muted-foreground">
        {listening
          ? "Leave that chat open. Tell it to stop when you're done."
          : connected
            ? "Your chat app is connected. Say this in it to start:"
            : "Connect it below, then say this in it to start:"}
      </p>
      {!listening && (
        <div className="flex flex-wrap items-center gap-2">
          <code className="rounded border border-border bg-muted px-2 py-1 text-xs text-foreground">
            {PHRASE}
          </code>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard.writeText(PHRASE).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              });
            }}
            className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-[11px] hover:border-foreground/25"
          >
            {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
            {copied ? "Copied" : "Copy"}
          </button>
          <button
            type="button"
            disabled={checking}
            onClick={() => startCheck(() => router.refresh())}
            className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-[11px] hover:border-foreground/25 disabled:opacity-50"
          >
            <RefreshCw className={`size-3 ${checking ? "animate-spin" : ""}`} />
            Check again
          </button>
        </div>
      )}
    </div>
  );
}
