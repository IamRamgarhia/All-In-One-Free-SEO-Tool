"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";

/** A sentence to paste somewhere else, copied by clicking anywhere on it. */
export function CopyLine({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        navigator.clipboard
          .writeText(text)
          .then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
          })
          .catch(() => toast.error("Couldn't copy. Select the text instead."));
      }}
      className="flex w-full items-start gap-3 rounded-lg border border-border bg-background px-3 py-2.5 text-left text-sm transition-colors hover:border-primary/50"
    >
      <span className="min-w-0 flex-1">{text}</span>
      <span className="inline-flex shrink-0 items-center gap-1 pt-0.5 text-xs text-muted-foreground">
        {copied ? <Check className="size-3.5 text-primary" /> : <Copy className="size-3.5" />}
        {copied ? "Copied" : "Copy"}
      </span>
    </button>
  );
}
