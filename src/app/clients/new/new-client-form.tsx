"use client";

import { useActionState, useState, useTransition } from "react";
import Link from "next/link";
import { GithubField } from "./github-field";
import {
  Globe,
  Loader2,
  Wand2,
  CheckCircle2,
  AlertCircle,
  Plug,
  FolderOpen,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { GoogleSetupDialog } from "@/components/shell/google-setup-dialog";
import { MarketFields } from "@/components/market-fields";
import { siteMarket } from "@/lib/site-market";
import {
  createClient,
  fetchClientMetadata,
  updateClient,
  type CreateClientResult,
  type UpdateClientResult,
} from "../actions";

const niches = [
  { value: "", label: "Skip for now" },
  { value: "local", label: "Local — physical storefront / service area" },
  { value: "ecommerce", label: "E-commerce — selling products online" },
  { value: "saas", label: "SaaS / B2B" },
  { value: "blog", label: "Blog / Content site" },
  { value: "services", label: "Professional services" },
];

type FormState = {
  name: string;
  url: string;
  country: string;
  language: string;
  description: string;
  logoUrl: string;
  address: string;
  phone: string;
  email: string;
  gbpUrl: string;
  localPath: string;
  githubRepo: string;
  baseBranch: string;
  prMode: "off" | "pr" | "pr_merge" | "pr_batch";
  facebook: string;
  twitter: string;
  instagram: string;
  linkedin: string;
  youtube: string;
  tiktok: string;
};

const emptyState: FormState = {
  name: "",
  url: "",
  country: "",
  language: "",
  description: "",
  logoUrl: "",
  address: "",
  phone: "",
  email: "",
  gbpUrl: "",
  localPath: "",
  githubRepo: "",
  baseBranch: "main",
  prMode: "off",
  facebook: "",
  twitter: "",
  instagram: "",
  linkedin: "",
  youtube: "",
  tiktok: "",
};

/**
 * The label each field shows, for the error summary.
 *
 * A raw key like `gbpUrl` in front of someone who typed into a box
 * called "Google Business profile" is the same problem one step
 * smaller. Keys with no input on this form are listed too — `id` and
 * `niche` can both fail validation, and an unexplained failure is worse
 * than an oddly-named one. Unknown keys fall back to the key itself.
 */
const FIELD_LABELS: Record<string, string> = {
  id: "Client",
  name: "Client name",
  url: "Website URL",
  niche: "Niche",
  description: "Description",
  logoUrl: "Logo URL",
  address: "Address",
  phone: "Phone",
  email: "Contact email",
  gbpUrl: "Google Business profile",
  localPath: "Local project folder",
  githubRepo: "GitHub repository",
  baseBranch: "Base branch",
  prMode: "Pull request mode",
  facebook: "Facebook",
  twitter: "X / Twitter",
  instagram: "Instagram",
  linkedin: "LinkedIn",
  youtube: "YouTube",
  tiktok: "TikTok",
};

type GoogleStatus = {
  configured: boolean;
  connected: boolean;
  credentialsSet: boolean;
  credentialsFromEnv: boolean;
  email: string | null;
};

export function NewClientForm({
  mode = "create",
  clientId,
  initialUrl,
  initialName,
  initialFields,
  measuredKeywords,
  googleStatus,
  googleClientId,
  googleHasSecret,
  googleRedirectUri,
}: {
  mode?: "create" | "update";
  clientId?: number;
  initialUrl?: string;
  initialName?: string;
  initialFields?: Partial<FormState>;
  /** Keywords with positions in the client's current market. */
  measuredKeywords?: number;
  googleStatus?: GoogleStatus;
  googleClientId?: string | null;
  googleHasSecret?: boolean;
  googleRedirectUri?: string;
} = {}) {
  const isEdit = mode === "update";
  const [state, formAction, pending] = useActionState<
    CreateClientResult | UpdateClientResult | null,
    FormData
  >(isEdit ? updateClient : createClient, null);
  const errors = state && !state.ok ? state.errors : {};
  const [googleDialogOpen, setGoogleDialogOpen] = useState(false);
  const [googleConnected, setGoogleConnected] = useState(
    googleStatus?.configured ?? false,
  );
  const [googleEmail, setGoogleEmail] = useState<string | null>(
    googleStatus?.email ?? null,
  );

  const [fields, setFields] = useState<FormState>({
    ...emptyState,
    url: initialUrl ?? "",
    name: initialName ?? "",
    ...(initialFields ?? {}),
  });
  const [fetchPending, startFetch] = useTransition();
  const [fetchMessage, setFetchMessage] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setFields((prev) => ({ ...prev, [key]: value }));
  }

  // When the URL field blurs, auto-fill silently if no fetch has run yet.
  // Saves the user a click — this is the "easiest path" wiring.
  function onUrlBlur() {
    const url = fields.url.trim();
    if (!url) return;
    if (fetchPending) return;
    if (fetchMessage?.tone === "success") return; // already done
    autoFill();
  }

  function autoFill() {
    const url = fields.url.trim();
    if (!url) {
      setFetchMessage({ tone: "error", text: "Enter a URL first." });
      return;
    }
    setFetchMessage(null);
    startFetch(async () => {
      const result = await fetchClientMetadata(url);
      if (!result.ok) {
        setFetchMessage({ tone: "error", text: result.error });
        return;
      }
      const m = result.metadata;
      const social = m.socialLinks ?? {};
      const market = siteMarket(m.url || url, m.documentLanguage);
      setFields((prev) => ({
        ...prev,
        country: prev.country || market.country,
        language: prev.language || market.language,
        // Don't overwrite values the user has already typed.
        name: prev.name || m.name || prev.name,
        url: m.url || prev.url,
        description: prev.description || m.description || "",
        logoUrl: prev.logoUrl || m.logoUrl || "",
        address: prev.address || m.address || "",
        phone: prev.phone || m.phone || "",
        email: prev.email || m.email || "",
        gbpUrl: prev.gbpUrl || m.gbpUrl || "",
        facebook: prev.facebook || social.facebook || "",
        twitter: prev.twitter || social.twitter || "",
        instagram: prev.instagram || social.instagram || "",
        linkedin: prev.linkedin || social.linkedin || "",
        youtube: prev.youtube || social.youtube || "",
        tiktok: prev.tiktok || social.tiktok || "",
      }));
      const filled = [
        m.name && "name",
        m.logoUrl && "logo",
        m.description && "description",
        m.address && "address",
        m.phone && "phone",
        m.email && "email",
        m.gbpUrl && "Google Business",
        Object.keys(social).length > 0 && "social links",
      ].filter(Boolean) as string[];
      setFetchMessage({
        tone: "success",
        text:
          filled.length > 0
            ? `Found ${filled.join(", ")}. Edit anything before saving.`
            : "Site loaded but we couldn't extract metadata. Fill the rest manually.",
      });
    });
  }

  return (
    // React resets a form after its action, which put the lists back to their
    // old choice when a save was rejected.
    <form
      action={formAction}
      onReset={(e) => e.preventDefault()}
      className="space-y-6"
    >
      {isEdit && clientId && (
        <input type="hidden" name="id" value={clientId} />
      )}
      {/* Website + auto-fill */}
      <div className="space-y-1.5">
        <Label htmlFor="url">Website URL</Label>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Globe className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="url"
              name="url"
              placeholder="dicecodes.com"
              value={fields.url}
              onChange={(e) => update("url", e.target.value)}
              onBlur={onUrlBlur}
              required
              className="pl-9"
              aria-invalid={Boolean(errors.url)}
            />
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={autoFill}
            disabled={fetchPending || !fields.url.trim()}
            title="Fetch logo, name, address, social links from the website"
          >
            {fetchPending ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Fetching…
              </>
            ) : (
              <>
                <Wand2 className="size-4" />
                Auto-fill
              </>
            )}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          We&apos;ll add https:// for you. Click <strong>Auto-fill</strong> to pull
          the logo, name, address, and social links straight from the site.
        </p>
        {errors.url && (
          <p className="text-xs text-destructive">{errors.url}</p>
        )}
        {fetchMessage && (
          <div
            className={`mt-2 flex items-start gap-2 rounded-md px-3 py-2 text-xs ring-1 ring-inset ${
              fetchMessage.tone === "success"
                ? "bg-emerald-500/10 text-emerald-300 ring-emerald-500/30"
                : "bg-rose-500/10 text-rose-300 ring-rose-500/30"
            }`}
          >
            {fetchMessage.tone === "success" ? (
              <CheckCircle2 className="size-3.5 shrink-0" />
            ) : (
              <AlertCircle className="size-3.5 shrink-0" />
            )}
            <span>{fetchMessage.text}</span>
          </div>
        )}
      </div>

      {/* Identity preview (logo + name + niche) */}
      <div className="grid gap-5 md:grid-cols-[auto_1fr]">
        <LogoPreview src={fields.logoUrl} />
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="name">Client name</Label>
            <Input
              id="name"
              name="name"
              placeholder="Dice Codes"
              value={fields.name}
              onChange={(e) => update("name", e.target.value)}
              required
              aria-invalid={Boolean(errors.name)}
            />
            {errors.name && (
              <p className="text-xs text-destructive">{errors.name}</p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="niche">Niche</Label>
            <select
              id="niche"
              name="niche"
              defaultValue=""
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              {niches.map((n) => (
                <option key={n.value} value={n.value}>
                  {n.label}
                </option>
              ))}
            </select>
            <p className="text-xs text-muted-foreground">
              Drives the auto-generated task list. You can change this later.
            </p>
          </div>
        </div>
      </div>

      {/* Market */}
      <div className="space-y-1.5">
        <MarketFields
          value={fields}
          onChange={(market) => setFields((prev) => ({ ...prev, ...market }))}
          saved={
            isEdit && initialFields?.country && initialFields.language
              ? { country: initialFields.country, language: initialFields.language }
              : undefined
          }
          measured={measuredKeywords}
        />
        <p className="text-xs text-muted-foreground">
          Where the client wants to be found. Rank checks and keyword ideas use
          it. A .com site doesn&apos;t say its country, so check this one.
        </p>
      </div>

      {/* Description */}
      <div className="space-y-1.5">
        <Label htmlFor="description">Description</Label>
        <textarea
          id="description"
          name="description"
          rows={2}
          value={fields.description}
          onChange={(e) => update("description", e.target.value)}
          className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        />
      </div>

      {/* Hidden field — logo url stays in form data */}
      <input type="hidden" name="logoUrl" value={fields.logoUrl} />

      {/* Contact + GBP */}
      <Section title="Contact & Google Business">
        <div className="grid gap-4 md:grid-cols-2">
          <Field
            label="Address"
            name="address"
            value={fields.address}
            onChange={(v) => update("address", v)}
            placeholder="123 Main St, Springfield, IL"
          />
          <Field
            label="Phone"
            name="phone"
            value={fields.phone}
            onChange={(v) => update("phone", v)}
            placeholder="+1 555 555 1234"
          />
          <Field
            label="Contact email"
            name="email"
            type="email"
            value={fields.email}
            onChange={(v) => update("email", v)}
            placeholder="hello@dicecodes.com"
          />
          <Field
            label="Google Business profile"
            name="gbpUrl"
            value={fields.gbpUrl}
            onChange={(v) => update("gbpUrl", v)}
            placeholder="maps.google.com/… or business name"
            hint="Paste the share link from Google Maps."
          />
          {mode === "update" && (
            <FolderField
              label="Local project folder"
              name="localPath"
              value={fields.localPath}
              onChange={(v) => update("localPath", v)}
              placeholder="C:\Users\you\work\dicecodes-site"
              hint="Optional. Where this site's source lives on this machine. Claude opens this folder when you start a task from the Tasks page."
            />
          )}
          {mode === "update" && (
            <GithubField
              repo={fields.githubRepo}
              branch={fields.baseBranch}
              folder={fields.localPath}
              onPick={(repo, branch) => {
                update("githubRepo", repo);
                update("baseBranch", branch);
              }}
            />
          )}
          {mode === "update" && (
            <PrModeField
              value={fields.prMode}
              onChange={(v) => update("prMode", v)}
              disabled={!fields.githubRepo.trim()}
            />
          )}
        </div>
      </Section>

      {/* Social links */}
      <Section
        title="Social links"
        subtitle="Auto-filled from the homepage when present. Edit anything that's wrong."
      >
        <div className="grid gap-4 md:grid-cols-2">
          <Field
            label="Facebook"
            name="facebook"
            value={fields.facebook}
            onChange={(v) => update("facebook", v)}
            placeholder="facebook.com/dicecodes"
          />
          <Field
            label="Instagram"
            name="instagram"
            value={fields.instagram}
            onChange={(v) => update("instagram", v)}
            placeholder="instagram.com/dicecodes"
          />
          <Field
            label="X / Twitter"
            name="twitter"
            value={fields.twitter}
            onChange={(v) => update("twitter", v)}
            placeholder="x.com/dicecodes"
          />
          <Field
            label="LinkedIn"
            name="linkedin"
            value={fields.linkedin}
            onChange={(v) => update("linkedin", v)}
            placeholder="linkedin.com/company/dicecodes"
          />
          <Field
            label="YouTube"
            name="youtube"
            value={fields.youtube}
            onChange={(v) => update("youtube", v)}
            placeholder="youtube.com/@dicecodes"
          />
          <Field
            label="TikTok"
            name="tiktok"
            value={fields.tiktok}
            onChange={(v) => update("tiktok", v)}
            placeholder="tiktok.com/@dicecodes"
          />
        </div>
      </Section>

      {/* Google integration — opens inline popup, skippable; hidden in edit mode */}
      {!isEdit && (
      <Section
        title="Connect Google data (optional)"
        subtitle="Skippable. After saving, you'll pick the Search Console + GA4 property for this client from a dropdown. The Google account you connect here serves every client — you don't have to do this twice."
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Bullet>Real keyword positions, clicks, impressions from Google itself.</Bullet>
          <Bullet>Quick-wins finder — keywords at positions 4-15, one tweak from page 1.</Bullet>
          <Bullet>Real organic traffic charts in PDF reports.</Bullet>
          <Bullet>Free forever — 25,000 GSC queries/day, 50,000 GA4/day.</Bullet>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant={googleConnected ? "outline" : "default"}
            size="sm"
            onClick={() => setGoogleDialogOpen(true)}
          >
            <Plug className="size-3.5" />
            {googleConnected
              ? `Connected${googleEmail ? ` (${googleEmail})` : ""}`
              : "Connect Google"}
          </Button>
          {googleConnected && (
            <span className="inline-flex items-center gap-1 text-xs text-emerald-300">
              <CheckCircle2 className="size-3.5" />
              Pick the property on this client&apos;s detail page after saving.
            </span>
          )}
        </div>
      </Section>
      )}

      {!isEdit && googleStatus && googleRedirectUri && (
        <GoogleSetupDialog
          open={googleDialogOpen}
          onClose={() => setGoogleDialogOpen(false)}
          initialStatus={googleStatus}
          redirectUri={googleRedirectUri}
          initialClientId={googleClientId ?? null}
          hasSecret={googleHasSecret ?? false}
          onConnected={(email) => {
            setGoogleConnected(true);
            setGoogleEmail(email);
          }}
        />
      )}

      {/*
        Everything that went wrong, where the button is.

        WHY: the action has always returned an error per field, and this
        form rendered two of them — `url` and `name`. The other
        seventeen were computed, sent, and dropped. Issue #61 is what
        that costs: a client with no GitHub repo failed on `githubRepo`,
        the save did nothing at all, and the screen said nothing, so the
        one field the user had just typed into looked like the broken
        one.

        Rendered from the error object itself rather than field by
        field, so a key with no input on this form — or one added
        later — still reaches the screen.
      */}
      {Object.keys(errors).length > 0 && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm"
        >
          <p className="font-medium text-destructive">
            {isEdit ? "Nothing was saved." : "The client was not added."}
          </p>
          <ul className="mt-1 space-y-0.5 text-xs text-destructive/90">
            {Object.entries(errors).map(([field, message]) => (
              <li key={field}>
                <span className="font-medium">{FIELD_LABELS[field] ?? field}:</span>{" "}
                {message}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex items-center gap-3 pt-2">
        <Button type="submit" disabled={pending}>
          {pending
            ? isEdit
              ? "Saving…"
              : "Adding…"
            : isEdit
              ? "Save changes"
              : "Add client"}
        </Button>
        <Link
          href={isEdit && clientId ? `/clients/${clientId}` : "/clients"}
          className="text-sm text-muted-foreground hover:underline"
        >
          Cancel
        </Link>
      </div>
    </form>
  );
}

function Bullet({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 text-xs text-muted-foreground">
      <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-violet-300" />
      <span>{children}</span>
    </div>
  );
}

function Section({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-3 rounded-xl border border-white/[0.06] bg-white/[0.015] p-4">
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        {subtitle && (
          <p className="text-xs text-muted-foreground">{subtitle}</p>
        )}
      </div>
      {children}
    </section>
  );
}

function Field({
  label,
  name,
  type = "text",
  value,
  onChange,
  placeholder,
  hint,
}: {
  label: string;
  name: string;
  type?: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  hint?: string;
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={name} className="text-xs">
        {label}
      </Label>
      <Input
        id={name}
        name={name}
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
      {hint && <p className="text-[11px] text-muted-foreground/80">{hint}</p>}
    </div>
  );
}

/** A text field plus a button that opens the OS folder dialog (see /api/pick-folder). */
const PR_MODES: { value: FormState["prMode"]; label: string; hint: string }[] = [
  { value: "off", label: "Edit files only", hint: "Claude changes files in the folder and leaves git alone." },
  { value: "pr", label: "Open a pull request", hint: "A branch and pull request per task. You review and merge." },
  {
    value: "pr_merge",
    label: "Open and merge",
    hint: "Opens the pull request, waits for tests and checks, and merges only if they pass.",
  },
  {
    value: "pr_batch",
    label: "One pull request per run",
    hint: "Claude commits every task of a queue run on one branch; one pull request is opened at the end. One preview and one deploy for the whole run.",
  },
];

function PrModeField({
  value,
  onChange,
  disabled,
}: {
  value: FormState["prMode"];
  onChange: (v: FormState["prMode"]) => void;
  disabled: boolean;
}) {
  return (
    <div className="space-y-1.5 md:col-span-2">
      <div className="text-xs font-medium">How Claude hands work back</div>
      <input type="hidden" name="prMode" value={disabled ? "off" : value} />
      <div className="flex flex-wrap gap-1.5">
        {PR_MODES.map((m) => {
          const active = (disabled ? "off" : value) === m.value;
          return (
            <button
              key={m.value}
              type="button"
              disabled={disabled && m.value !== "off"}
              onClick={() => onChange(m.value)}
              className={`rounded-full px-2.5 py-1 text-[11px] ring-1 ring-inset transition-colors disabled:opacity-40 ${
                active
                  ? "bg-violet-500/15 text-violet-300 ring-violet-500/30"
                  : "bg-white/5 text-muted-foreground ring-white/10 hover:bg-white/10"
              }`}
            >
              {m.label}
            </button>
          );
        })}
      </div>
      <p className="text-[11px] text-muted-foreground">
        {disabled
          ? "Add the GitHub repository above to use pull requests."
          : PR_MODES.find((m) => m.value === value)?.hint}
      </p>
    </div>
  );
}

function FolderField({
  label,
  name,
  value,
  onChange,
  placeholder,
  hint,
}: {
  label: string;
  name: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  hint?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function browse() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/pick-folder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ start: value }),
      });
      const data = (await res.json()) as { ok: boolean; path?: string | null; error?: string };
      if (!data.ok) setError(data.error ?? "Could not open the folder dialog.");
      else if (data.path) onChange(data.path);
    } catch {
      setError("Could not open the folder dialog. Type the path instead.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-1 md:col-span-2">
      <Label htmlFor={name} className="text-xs">
        {label}
      </Label>
      <div className="flex gap-2">
        <Input
          id={name}
          name={name}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
        />
        <Button type="button" variant="outline" onClick={browse} disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : <FolderOpen />}
          Browse…
        </Button>
      </div>
      {error && <p className="text-[11px] text-destructive">{error}</p>}
      {hint && <p className="text-[11px] text-muted-foreground/80">{hint}</p>}
    </div>
  );
}

function LogoPreview({ src }: { src: string }) {
  if (!src) {
    return (
      <div className="flex size-20 items-center justify-center rounded-xl border border-dashed border-white/10 text-[10px] uppercase tracking-wider text-muted-foreground/50">
        Logo
      </div>
    );
  }
  return (
    <div className="flex size-20 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-white/5">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt="Site logo preview"
        className="max-h-full max-w-full object-contain"
        onError={(e) => {
          (e.currentTarget as HTMLImageElement).style.display = "none";
        }}
      />
    </div>
  );
}
