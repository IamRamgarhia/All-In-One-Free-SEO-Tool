"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Check, Copy, ExternalLink } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  FEEDBACK_KINDS,
  OPEN_FEEDBACK,
  feedbackBody,
  feedbackUrl,
  screenOf,
  type FeedbackKind,
} from "@/lib/feedback";

/**
 * One form for all feedback, opened from the profile menu or the dashboard
 * card. It opens GitHub with the text filled in and sends nothing itself.
 */
export function FeedbackDialog({ version }: { version: string | null }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<FeedbackKind>("problem");
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [copied, setCopied] = useState(false);
  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(OPEN_FEEDBACK, show);
    return () => window.removeEventListener(OPEN_FEEDBACK, show);
  }, []);

  if (!open) return null;

  const ready = title.trim().length > 0;
  const { url, shortened } = feedbackUrl({ kind, title, details, version, path });

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(
        `${FEEDBACK_KINDS[kind].prefix} ${title.trim()}\n\n${feedbackBody({ details, version, path })}`,
      );
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked. The text is still in the form to select.
    }
  };

  return (
    <Dialog
      open
      onClose={close}
      title="Report a problem or suggest something"
      description="This opens GitHub with your message filled in. Nothing is sent until you press submit there."
    >
      <div className="space-y-4">
        <fieldset className="grid gap-2 sm:grid-cols-3">
          <legend className="sr-only">What is it about?</legend>
          {(Object.keys(FEEDBACK_KINDS) as FeedbackKind[]).map((k) => (
            <label
              key={k}
              className={`cursor-pointer rounded-lg border p-3 text-xs focus-within:ring-2 focus-within:ring-ring ${
                kind === k ? "border-primary bg-primary/10" : "border-border hover:bg-accent"
              }`}
            >
              <input
                type="radio"
                name="feedback-kind"
                className="sr-only"
                checked={kind === k}
                onChange={() => setKind(k)}
              />
              <span className="block font-medium">{FEEDBACK_KINDS[k].label}</span>
              <span className="mt-0.5 block text-muted-foreground">{FEEDBACK_KINDS[k].hint}</span>
            </label>
          ))}
        </fieldset>

        <div className="space-y-1.5">
          <Label htmlFor="feedback-title">In one line</Label>
          <Input
            id="feedback-title"
            value={title}
            maxLength={150}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="feedback-details">Details (optional)</Label>
          <textarea
            id="feedback-details"
            rows={5}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder={FEEDBACK_KINDS[kind].placeholder}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        <p className="text-xs text-muted-foreground">
          GitHub messages are public, so leave out passwords, keys and client names. We
          only add your app version ({version ?? "unknown"}) and this screen (
          {screenOf(path)}).
          {shortened &&
            " Your text is too long for the link: copy it first, then paste it on GitHub."}
        </p>

        <div className="flex flex-wrap items-center gap-2">
          {ready ? (
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              <ExternalLink className="size-4" />
              Continue on GitHub
            </a>
          ) : (
            <span
              aria-disabled="true"
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border px-4 text-sm text-muted-foreground"
            >
              Write one line to continue
            </span>
          )}
          <button
            type="button"
            disabled={!ready}
            onClick={copy}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border px-3 text-sm hover:bg-accent disabled:opacity-50"
          >
            {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
            {copied ? "Copied" : "Copy text"}
          </button>
          <span className="text-xs text-muted-foreground">Needs a free GitHub account.</span>
        </div>
      </div>
    </Dialog>
  );
}
