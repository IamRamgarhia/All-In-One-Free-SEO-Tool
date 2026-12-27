/**
 * "Tell us" — a problem, an idea or a small thing, as a GitHub issue.
 *
 * Nothing is sent from here. This builds a link to GitHub's own new-issue
 * page with the text filled in; the person reads it there and decides
 * whether to post it. An issue is public, so the only details added are the
 * app version and which kind of screen it was, never an address with a
 * client in it.
 */
import { REPO_NEW_ISSUE_URL } from "./repo";

export type FeedbackKind = "problem" | "idea" | "small";

export const FEEDBACK_KINDS: Record<
  FeedbackKind,
  { label: string; hint: string; prefix: string; placeholder: string }
> = {
  problem: {
    label: "Something is wrong",
    hint: "An error, a wrong number, a button that does nothing",
    prefix: "[Problem]",
    placeholder: "What did you do, what happened, and what did you expect instead?",
  },
  idea: {
    label: "I have an idea",
    hint: "A new tool, or a better way to do something",
    prefix: "[Idea]",
    placeholder: "What would you like to be able to do, and what would it help with?",
  },
  small: {
    label: "Something small",
    hint: "A confusing word, a typo, a colour, one click too many",
    prefix: "[Small]",
    placeholder: "Tiny things count. What would make it nicer?",
  },
};

/** GitHub refuses addresses much longer than this. */
const MAX_URL = 7_500;

/** "/clients/42/audits?q=acme" → "/clients/…/audits". */
export function screenOf(path: string): string {
  const clean = path.split(/[?#]/)[0];
  // Page names are words of our own. Numbers, tokens and anything with a
  // dot, a capital or an encoded character came from the user's data.
  return (
    clean
      .split("/")
      .map((part) => (part === "" || /^[a-z]+(?:-[a-z0-9]+)*$/.test(part) && part.length <= 40 ? part : "…"))
      .join("/") || "/"
  );
}

export function feedbackBody(o: { details: string; version: string | null; path: string }): string {
  return `${o.details.trim()}

---
App version: ${o.version ?? "unknown"}
Screen: ${screenOf(o.path)}`;
}

export function feedbackUrl(o: {
  kind: FeedbackKind;
  title: string;
  details: string;
  version: string | null;
  path: string;
}): { url: string; shortened: boolean } {
  const build = (details: string) => {
    const u = new URL(REPO_NEW_ISSUE_URL);
    u.searchParams.set("title", `${FEEDBACK_KINDS[o.kind].prefix} ${o.title.trim()}`);
    u.searchParams.set("body", feedbackBody({ ...o, details }));
    return u.toString();
  };
  const full = build(o.details);
  if (full.length <= MAX_URL) return { url: full, shortened: false };
  // By characters, not UTF-16 halves: half an emoji cannot be encoded. A
  // Hindi letter takes nine characters in an address and a Latin one takes
  // one, so the length that fits has to be searched for.
  const chars = [...o.details];
  const note = "\n\n(The rest was too long for the link. Please paste it here.)";
  let low = 0;
  let high = chars.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (build(chars.slice(0, mid).join("") + note).length <= MAX_URL) low = mid;
    else high = mid - 1;
  }
  return { url: build(chars.slice(0, low).join("") + note), shortened: true };
}

/** Fired by the menu and the dashboard card; the dialog listens. */
export const OPEN_FEEDBACK = "seo:open-feedback";
export const FEEDBACK_CARD_KEY = "support.feedback_card_hidden";
