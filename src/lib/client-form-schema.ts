/**
 * What the add/edit client form is allowed to submit.
 *
 * Lives here rather than inside `app/clients/actions.ts` because that
 * file is `"use server"`, where every export must be an async function —
 * so the schema could not be exported and could not be tested. It was
 * not, and issue #61 is what that cost: a validation rule rejected every
 * edit of every client without a GitHub repo, for months, in silence.
 *
 * Pure data and pure functions. No database, no request scope.
 */

import { z } from "zod";
import { isSafeBranch, normalizeGithubRepo } from "./github-repo";

export const CLIENT_NICHES = [
  "local",
  "ecommerce",
  "saas",
  "blog",
  "services",
] as const;

/**
 * An optional text field. An empty box means "not set", never `""`.
 *
 * WHY A TRANSFORM AND NOT `.or(z.literal(""))`: that is what this was,
 * and the `.or` branch was unreachable. A union tries its LEFT side
 * first, and `z.string().trim().max(500).optional()` happily ACCEPTS
 * `""` — so the empty-string literal never ran and `""` came out the
 * other end.
 *
 * `githubRepo` then refines with `v === undefined ||
 * normalizeGithubRepo(v) !== null`. An untouched, hidden, empty repo box
 * submits `""`, which is neither undefined nor a repo, so the whole form
 * failed on a field the user could not see and had never typed into.
 *
 * Measured against the real build before the fix:
 * `{"ok":false,"errors":{"githubRepo":"Use owner/name or a github.com
 * link."}}` — returned by the action, and rendered nowhere, because the
 * form displayed errors for `url` and `name` only.
 *
 * The reported symptom was that one field, "Google Business profile",
 * would not save. Nothing saved. Nothing ever had, for such a client.
 */
export const optionalString = z
  .string()
  .trim()
  .max(500)
  .optional()
  .transform((v) => (v === "" ? undefined : v));

export const clientInput = z.object({
  name: z.string().trim().min(1, "Name is required").max(120),
  url: z
    .string()
    .trim()
    .min(1, "URL is required")
    .transform((v) => (/^https?:\/\//i.test(v) ? v : `https://${v}`))
    .pipe(z.string().url("Enter a valid URL")),
  niche: z
    .enum(CLIENT_NICHES)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  // Optional pre-populated fields (from auto-fetch). All best-effort.
  logoUrl: optionalString,
  description: optionalString,
  address: optionalString,
  phone: optionalString,
  email: optionalString,
  gbpUrl: optionalString,
  localPath: optionalString,
  githubRepo: optionalString.refine(
    (v) => v === undefined || normalizeGithubRepo(v) !== null,
    { message: "Use owner/name or a github.com link." },
  ),
  baseBranch: z
    .string()
    .trim()
    .refine((v) => v === "" || isSafeBranch(v), {
      message: "That is not a valid branch name.",
    })
    .optional(),
  prMode: z.enum(["off", "pr", "pr_merge", "pr_batch"]).optional(),
  facebook: optionalString,
  twitter: optionalString,
  instagram: optionalString,
  linkedin: optionalString,
  youtube: optionalString,
  tiktok: optionalString,
});

export const updateClientInput = clientInput.extend({
  id: z.coerce.number().int().positive(),
});

/**
 * Every key either schema can report an error under.
 *
 * Exported so the form can be held to showing all of them. The form used
 * to render two.
 */
export const CLIENT_FORM_FIELDS = [
  ...Object.keys(clientInput.shape),
  "id",
] as const;
