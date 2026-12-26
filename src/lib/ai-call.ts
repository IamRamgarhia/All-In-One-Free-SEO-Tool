import { headers } from "next/headers";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { clients } from "@/db/schema";
import {
  isOwnBrand,
  mentionsExampleBrand,
  scrubExampleBrand,
} from "./example-brand-guard";
import {
  backupProvider,
  getApiKey,
  getCallableProvider,
  getOllamaUrl,
} from "./api-keys";
import { getSetting } from "./settings-store";
import { checkMonthlyCap, logAiCall } from "./ai-usage";

// Cap how much of the user/system prompt we persist to ai_usage_log.
// Full prompts may contain pasted API keys, OAuth tokens, or other
// secrets — and the ai_usage_log table is NOT encrypted at rest.
// A short preview is enough for debugging without becoming a credential
// leak vector if data.db is ever backed up to an untrusted location.
const LOG_PROMPT_PREVIEW_CHARS = 300;
function logPreview(text: string): string {
  if (typeof text !== "string") return "";
  if (text.length <= LOG_PROMPT_PREVIEW_CHARS) return text;
  return text.slice(0, LOG_PROMPT_PREVIEW_CHARS) + "... (truncated)";
}
import { withAiPermit } from "./ai-semaphore";
import { dispatchProviderCall, defaultModelFor } from "./provider-dispatch";
import { isModelForProvider } from "./ai-model-presets";
import { estimateTokens } from "./ai-cost";
import {
  classifyProviderError,
  emptyResponseFailure,
  monthlyCapFailure,
  noProviderFailure,
  type AiFailure,
  type AiResult,
} from "./ai-error";

export type AiFeatureName =
  | "exec_summary"
  | "blog_draft"
  | "title_rewrite"
  | "meta_rewrite"
  | "review_reply"
  | "content_idea"
  | "ai_sentiment"
  | "geo_swot"
  | "general";

export type AiCallOptions = {
  system: string;
  user: string;
  maxTokens?: number;
  temperature?: number;
  /** Per-call timeout in ms. Defaults to 60s — blog writing can be slow. */
  timeoutMs?: number;
  /**
   * Bypass credit-saver mode. Use only for features where terse output is
   * useless (e.g. full blog drafts that need to be long by definition).
   */
  ignoreCreditSaver?: boolean;
  /**
   * Tags this call so the feedback-learning module can inject learned
   * style rules into the system prompt. Optional but recommended for
   * any user-facing feature that takes corrections.
   */
  feature?: AiFeatureName;
  /** Scopes learned rules to this client when set. */
  clientId?: number | null;
  /**
   * Per-call provider override. When set, the call uses this provider instead
   * of the workspace's active provider. The user must still have a key
   * configured for the override; otherwise we fall back to the active provider
   * (or null if nothing's configured at all).
   */
  providerOverride?: import("./api-keys").ActiveProvider;
  /** Per-call model override paired with providerOverride (or active). */
  modelOverride?: string;
  /** Sent only to a connected chat app; callAIVision handles the rest. */
  images?: { mimeType: string; base64: string }[];
};

/**
 * Calls whichever AI provider the user has set as active. Returns the text
 * response, or null on any failure (no key, network, parsing, etc.).
 *
 * One implementation here means every feature (exec summaries, blog writing,
 * future agents) gets the same provider routing for free.
 *
 * Credit-saver mode (toggled in Settings → AI):
 *   - prepends "Be terse — 2-4 sentences" to the system prompt
 *   - caps maxTokens at 500
 *   - lowers temperature for deterministic answers (cheaper rerolls)
 *   - features that need length (blog writer) opt out via ignoreCreditSaver
 */
/**
 * Back-compat shim. Returns the text, or null on any failure.
 *
 * Prefer `callAIResult` for anything user-facing: this signature is
 * exactly the problem the audit found — every failure mode (no key,
 * retired model, spend cap, timeout, provider 500) collapsed into the
 * same `null`, and all 68 call sites rendered the same empty box.
 */
export async function callAI(opts: AiCallOptions): Promise<string | null> {
  const r = await callAIResult(opts);
  if (!r.ok) recordAiFailure(r.failure);
  return r.ok ? r.text : null;
}

/**
 * Per-request holder for the last AI failure.
 *
 * There are 65 `await callAI(...)` sites, almost all shaped like:
 *
 *     const text = await callAI({ ... });
 *     if (text) { ...use it... }
 *
 * When it's null they skip silently — no error, no message, nothing to
 * tell the user an AI step was even attempted. Rewriting all 65 to
 * `callAIResult` and threading a failure object through each return type
 * is the thorough fix and a very large diff across 52 files.
 *
 * This is the small one. `callAI` records why it failed, and any action
 * can surface it by adding a single field to what it already returns:
 *
 *     return { ok: true, rows, aiFailure: lastAiFailure() };
 *
 * Keyed on the request, so two users hitting different tools at the same
 * time can't see each other's failure — the bug a module-level variable
 * would have introduced.
 *
 * This was React's `cache()`, which only remembers during a page render.
 * Nearly every caller is a server action, where it hands out a new holder
 * each time, so the reason was recorded and never read back. Next returns
 * the same `headers()` object for the whole of a request, actions included.
 */
const failures = new WeakMap<object, AiFailure>();

/** Null outside a request: the scheduler, or a script. */
function currentRequest(): object | null {
  try {
    return headers();
  } catch {
    return null;
  }
}

function recordAiFailure(failure: AiFailure): void {
  const request = currentRequest();
  if (request) failures.set(request, failure);
}

/**
 * Why the most recent `callAI` in this request failed, or null.
 *
 * Returns null when the call succeeded, so `aiFailure: lastAiFailure()`
 * is safe to add unconditionally.
 */
export function lastAiFailure(): AiFailure | null {
  const request = currentRequest();
  return (request && failures.get(request)) ?? null;
}

/**
 * The real entry point. Always resolves; on failure carries a reason
 * code plus a sentence naming the fix and a link to the setting.
 */
export async function callAIResult(opts: AiCallOptions): Promise<AiResult> {
  // Per-call override takes precedence — but only if the user has a key
  // for it. Otherwise fall back to the workspace active provider.
  let active: import("./api-keys").ActiveProvider | null = null;
  if (opts.providerOverride) {
    if (opts.providerOverride === "mcp") {
      active = "mcp";
    } else if (opts.providerOverride === "ollama") {
      const url = await getOllamaUrl();
      if (url) active = "ollama";
    } else {
      const k = await getApiKey(opts.providerOverride);
      if (k) active = opts.providerOverride;
    }
  }
  if (!active) active = await getCallableProvider();
  if (!active) return { ok: false, failure: noProviderFailure() };

  // Enforce monthly cap if set. The chat app runs on the user's own plan
  // and costs this install nothing, so the cap does not apply to it.
  const cap = await checkMonthlyCap();
  if (cap.capped && active !== "mcp") {
    void logAiCall({
      feature: opts.feature ?? "general",
      provider: active,
      model: null,
      promptText: logPreview(opts.user),
      completionText: null,
      status: "blocked_by_cap",
      errorMsg: `Monthly AI cap of $${cap.capUsd?.toFixed(2)} reached.`,
      clientId: opts.clientId ?? null,
    });
    return { ok: false, failure: monthlyCapFailure(cap.capUsd ?? null) };
  }

  let system = opts.system;
  let max = opts.maxTokens ?? 2000;
  let temperature = opts.temperature ?? 0.6;
  const timeoutMs = opts.timeoutMs ?? 60_000;

  // Memory + cost ceiling. A 16k-token response is ~64 KB of string and
  // covers any single AI feature we ship. Anything higher is almost
  // certainly a feature-spec mistake; cap silently rather than letting
  // a runaway prompt eat memory + cost.
  const HARD_TOKEN_CEILING = 16_000;
  if (max > HARD_TOKEN_CEILING) max = HARD_TOKEN_CEILING;

  // Truncate runaway user prompts. Cap at ~50k chars (~12k tokens). Most
  // legitimate prompts are under 5k chars; anything bigger usually means
  // a content-pasting tool forgot to summarize.
  const HARD_USER_CHARS = 50_000;
  const safeUser =
    opts.user.length > HARD_USER_CHARS
      ? opts.user.slice(0, HARD_USER_CHARS) + "\n\n[truncated]"
      : opts.user;

  if (!opts.ignoreCreditSaver) {
    const saver = await getSetting<boolean>("ai.credit_saver.enabled");
    if (saver) {
      system = `Credit-saver mode: keep your answer to 2-4 short sentences. Skip pleasantries, headers, and preamble. Lead with the most useful information first.\n\n${system}`;
      max = Math.min(max, 500);
      temperature = Math.min(temperature, 0.3);
    }
  }

  // Inject learned style rules from the feedback-driven preference store.
  // Silent on failure — never let the learning layer break the call.
  if (opts.feature) {
    try {
      const { getStylePromptForFeature } = await import("./ai-learn");
      const stylePrompt = await getStylePromptForFeature({
        feature: opts.feature,
        clientId: opts.clientId,
      });
      if (stylePrompt) {
        system = `${system}\n\n${stylePrompt}`;
      }
    } catch {
      // ignore
    }
  }

  // Wrap dispatch with logging — each path returns (text, model)
  const start = Date.now();
  let model: string | null = null;
  let text: string | null = null;
  let errorMsg: string | undefined;

  // Precedence: what this call asked for, then what the user chose in
  // Settings, then the provider's first preset. The middle one did not
  // exist, so a preference set anywhere was forgotten on the next call.
  const savedModel = (await getSetting<string>("ai.default_model"))?.trim();
  const pickedModel =
    opts.modelOverride?.trim() ||
    (savedModel && isModelForProvider(active, savedModel) ? savedModel : "") ||
    defaultModelFor(active);

  // Captured by the dispatch layer when a provider rejects the call.
  // Without this, a retired model id, a bad key, and a network blip all
  // arrived at the UI as the same nothing.
  let providerError: { status: number; body: string } | null = null;

  // Acquire one of the global AI permits. Caps workspace-wide
  // concurrency so the daily-agent's batch generations don't burst
  // the provider's rate limit and break a manual user action that
  // happens to fire at the same moment. Permits are auto-released
  // in finally even when the dispatch throws.
  //
  // The chat app takes no permit: it answers in minutes, not seconds, and
  // two waiting pages would lock every other AI feature out.
  const permit =
    active === "mcp" ? (fn: () => Promise<void>) => fn() : withAiPermit<void>;
  await permit(async () => {
    try {
      // Single dispatch call — every provider (gemini, anthropic, openai,
      // groq, openrouter, perplexity, ollama, mistral, deepseek, cerebras,
      // together, github) is defined in provider-dispatch.ts. Adding a new
      // provider means one registry entry, not a new branch here.
      model = pickedModel;
      text = await dispatchProviderCall(active!, {
        system,
        user: safeUser,
        model: pickedModel,
        maxTokens: max,
        temperature,
        timeoutMs,
        caller: "ai-call",
        feature: opts.feature,
        clientId: opts.clientId,
        images: opts.images,
        onFailure: (status, body) => {
          providerError = { status, body };
        },
        // The model that ANSWERED, which is not always the one asked
        // for: Gemini falls back down a chain when a model is retired or
        // out of quota. Without this, ai_calls recorded the request and
        // Settings → AI usage agreed with a model that never ran.
        onModelUsed: (used) => {
          model = used;
        },
      });
    } catch (err) {
      errorMsg = (err as Error).message;
      text = null;
    }
  });

  // Resolve the failure BEFORE logging so ai_usage_log records the same
  // human-readable reason the user was shown — makes Settings → AI usage
  // a usable debugging surface instead of a wall of nulls.
  const failure: AiFailure | null = text
    ? null
    : providerError
      ? classifyProviderError(
          (providerError as { status: number; body: string }).status,
          (providerError as { status: number; body: string }).body,
          { provider: active, model: pickedModel },
        )
      : errorMsg
        ? classifyProviderError(0, errorMsg, {
            provider: active,
            model: pickedModel,
          })
        : emptyResponseFailure(active, pickedModel);

  // The chat app left between choosing it and asking it. Same rule as
  // getCallableProvider: a saved key is the backup.
  if (failure?.reason === "mcp_not_listening") {
    const backup = await backupProvider();
    if (backup) {
      return callAIResult({ ...opts, providerOverride: backup, modelOverride: undefined });
    }
  }

  // Log every call (success or failure) — async-fire, never block.
  //
  // promptTokens is estimated from `opts.user` at full length, not the
  // 300-char logging preview. Estimating from the preview under-counted
  // prompt tokens by orders of magnitude, so spend tracking and the
  // monthly cap were both computed from a number that had no relation
  // to what was actually sent.
  void logAiCall({
    feature: opts.feature ?? "general",
    provider: active,
    model,
    promptText: logPreview(`${system}\n\n${opts.user}`),
    promptTokens: estimateTokens(`${system}\n\n${safeUser}`),
    completionText: text,
    latencyMs: Date.now() - start,
    clientId: opts.clientId ?? null,
    status: text ? "ok" : "error",
    errorMsg: failure?.message ?? errorMsg,
  });

  // `model` is the one that ANSWERED — onModelUsed overwrote the
  // requested id when a provider fell back. Handing it back lets a
  // caller say which model produced what it is showing.
  if (text) {
    const scrubbed = await scrubLeakedExampleBrand(
      text,
      opts.clientId ?? null,
      {
        prompt: `${system}\n\n${safeUser}`,
      },
    );
    return { ok: true, text: scrubbed, model: model ?? undefined };
  }
  return {
    ok: false,
    failure: failure ?? emptyResponseFailure(active, pickedModel),
  };
}

/**
 * Take the example brand out of model output before any caller sees it.
 *
 * Two prompts carry a worked example with a brand name in it, and a
 * model shown "Home - Dice Codes" as the shape of a good title will
 * sometimes hand the name back for a client it was never told the brand
 * of. The field's whole purpose is to be copied, so a leak that gets
 * past review gets published on somebody else's site.
 *
 * Sitting here rather than at the 68 call sites: one place cannot be
 * forgotten by the next feature, and a second copy of this rule would be
 * free to drift from the first.
 *
 * Costs one substring scan on the common path. The client lookup only
 * happens when the brand is actually present, which should be never.
 */
async function scrubLeakedExampleBrand(
  text: string,
  clientId: number | null,
  opts: { prompt: string },
): Promise<string> {
  if (!mentionsExampleBrand(text)) return text;

  // The user asked about this brand, so naming it back is the right
  // answer, not a leak.
  //
  // This was found by running the guard against a real model rather than
  // reading it: meta-tag-generator takes a `brand` field, the live check
  // fills it in with this very brand, and the first version of this
  // function deleted it from all five suggestions it had been asked to
  // write. A guard that quietly removes what somebody typed is worse
  // than the leak it was added for.
  if (mentionsExampleBrand(opts.prompt)) return text;

  let ownBrand = false;
  if (clientId != null) {
    try {
      const row = await db
        .select({ url: clients.url, name: clients.name })
        .from(clients)
        .where(eq(clients.id, clientId))
        .get();
      if (row) ownBrand = isOwnBrand(row);
    } catch {
      // A failed lookup must not let the mention through. Scrubbing a
      // genuine Dice Codes title costs that one client a word; shipping
      // the wrong company's name into someone else's page is worse.
      ownBrand = false;
    }
  }

  const { text: cleaned, removed } = scrubExampleBrand(text, { ownBrand });
  if (removed > 0) {
    // Loudly, on purpose. Quietly tidying this up would hide a prompt
    // that has started leaking, which is the thing worth knowing.
    console.warn(
      `[ai] stripped ${removed} mention(s) of the example brand from model output` +
        (clientId != null ? ` for client ${clientId}` : ""),
    );
  }
  return cleaned;
}

// Provider-specific callers moved to src/lib/provider-dispatch.ts.
// Everything above this line goes through dispatchProviderCall().
