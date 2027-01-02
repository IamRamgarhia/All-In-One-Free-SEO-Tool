import { getSetting, setSetting } from "./settings-store";
import { decrypt, ensureEncrypted, isEncrypted } from "./crypto";

export type { Provider } from "./api-providers";
export { PROVIDER_CATALOG } from "./api-providers";
import type { Provider } from "./api-providers";

const ENV_VAR: Record<Provider, string> = {
  openai: "OPENAI_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  gemini: "GEMINI_API_KEY",
  perplexity: "PERPLEXITY_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
  groq: "GROQ_API_KEY",
  mistral: "MISTRAL_API_KEY",
  deepseek: "DEEPSEEK_API_KEY",
  cerebras: "CEREBRAS_API_KEY",
  together: "TOGETHER_API_KEY",
  "aiapi-network": "AIAPI_NETWORK_API_KEY",
  github: "GITHUB_TOKEN",
};

const SETTING_KEY: Record<Provider, `api.${Provider}`> = {
  openai: "api.openai",
  anthropic: "api.anthropic",
  gemini: "api.gemini",
  perplexity: "api.perplexity",
  openrouter: "api.openrouter",
  groq: "api.groq",
  mistral: "api.mistral",
  deepseek: "api.deepseek",
  cerebras: "api.cerebras",
  together: "api.together",
  "aiapi-network": "api.aiapi-network",
  github: "api.github",
};

export async function getApiKey(provider: Provider): Promise<string | null> {
  // Settings DB takes precedence — that's what the user pasted in the UI.
  const fromDb = await getSetting<string>(SETTING_KEY[provider]);
  if (fromDb && fromDb.length > 0) {
    const plain = decrypt(fromDb);
    // Decrypt failed — key missing or corrupt. Don't send `enc:v1:...`
    // ciphertext as the API key Bearer token. Fall through to env var.
    if (plain === null) {
      const fromEnvFallback = process.env[ENV_VAR[provider]];
      return fromEnvFallback && fromEnvFallback.length > 0 ? fromEnvFallback : null;
    }
    // Lazy migration: if the row was stored plaintext, re-write encrypted
    // on first read so subsequent reads/backups carry the protected form.
    if (!isEncrypted(fromDb) && plain) {
      void setSetting(SETTING_KEY[provider], ensureEncrypted(plain)).catch(
        () => undefined,
      );
    }
    return plain;
  }

  const fromEnv = process.env[ENV_VAR[provider]];
  if (fromEnv && fromEnv.length > 0) return fromEnv;

  return null;
}

export async function getOllamaUrl(): Promise<string> {
  const fromDb = await getSetting<string>("api.ollama_url");
  if (fromDb && fromDb.length > 0) return fromDb.replace(/\/+$/, "");
  return process.env.OLLAMA_URL?.replace(/\/+$/, "") ?? "http://localhost:11434";
}

/**
 * Has the user actually pointed us at an Ollama server, as opposed to
 * `getOllamaUrl()` handing back its hardcoded localhost default?
 *
 * The distinction matters more than it looks. `configuredProviders()`
 * used to call `getOllamaUrl()` and test `url.length > 0` — which is
 * true unconditionally, because of that default. So Ollama counted as
 * configured on every install, `getActiveProvider()` never returned
 * null, and a brand-new user with no keys at all was told
 *
 *   "Couldn't reach ollama — check your internet connection"
 *
 * instead of "No AI provider is set up yet. Add a free Gemini or Groq
 * key in Settings → AI." It also made the no-provider branch in
 * ai-error.ts unreachable, so the one message written for exactly this
 * situation could never appear.
 */
export async function hasExplicitOllamaUrl(): Promise<boolean> {
  const fromDb = await getSetting<string>("api.ollama_url");
  if (fromDb && fromDb.trim().length > 0) return true;
  return (process.env.OLLAMA_URL ?? "").trim().length > 0;
}

/** `mcp` is the chat app connected over MCP, answering through lib/mcp-ai. */
export type ActiveProvider = Provider | "ollama" | "mcp";

/**
 * The connected chat app is the main provider: a session that is waiting
 * for work is used ahead of any key nobody explicitly picked.
 *
 * Returns the user's chosen "active" AI provider — used by every single-LLM
 * feature (exec summary, chatbot, OCR extraction). If they haven't picked one
 * explicitly, picks the first configured provider in catalog priority order.
 *
 * Returns null if literally nothing is configured.
 */
export async function getActiveProvider(): Promise<ActiveProvider | null> {
  const explicit = await getSetting<string>("ai.active_provider");
  if (explicit === "mcp") return "mcp";
  if (explicit) {
    // Validate it's still a configured provider
    const { byId } = await configuredProviders();
    if (byId[explicit]) return explicit as ActiveProvider;
  }
  // Fall back to first configured in priority order
  const { workerListening } = await import("./mcp-ai/queue");
  if (await workerListening().catch(() => false)) return "mcp";
  const { ids } = await configuredProviders();
  if (ids[0]) return ids[0];
  // No key, but a chat app has connected before: say "start it" rather
  // than "you have no AI".
  return (await getSetting<string>("mcp.last_seen_at")) ? "mcp" : null;
}

/**
 * The provider a call made right now should go to.
 *
 * Differs from the active one in a single case: the chat app is the
 * choice, nobody is at it, and a key is saved. The key is the backup, so
 * overnight work still runs.
 */
export async function getCallableProvider(): Promise<ActiveProvider | null> {
  const active = await getActiveProvider();
  if (active !== "mcp") return active;
  const { workerListening } = await import("./mcp-ai/queue");
  if (await workerListening().catch(() => false)) return "mcp";
  return (await backupProvider()) ?? "mcp";
}

/** The first saved key (or Ollama), used when the chat app is not there. */
export async function backupProvider(): Promise<ActiveProvider | null> {
  const { ids } = await configuredProviders();
  return ids[0] ?? null;
}

/**
 * Returns the list of providers that currently have a key configured
 * (either in DB or in env). Order matches the catalog (free first).
 */
export async function configuredProviders(): Promise<{
  ids: (Provider | "ollama")[];
  byId: Record<string, boolean>;
}> {
  const { PROVIDER_CATALOG } = await import("./api-providers");
  const byId: Record<string, boolean> = {};
  const ids: (Provider | "ollama")[] = [];

  for (const p of PROVIDER_CATALOG) {
    let configured = false;
    if (p.id === "ollama") {
      // Ollama has no API key, so "configured" means the user actually
      // gave us a server URL — NOT that getOllamaUrl() returned its
      // localhost default, which it always does. See hasExplicitOllamaUrl.
      configured = await hasExplicitOllamaUrl();
    } else {
      const k = await getApiKey(p.id as Provider);
      configured = k !== null;
    }
    byId[p.id] = configured;
    if (configured) ids.push(p.id);
  }
  return { ids, byId };
}
