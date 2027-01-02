"use server";

import { revalidatePath } from "next/cache";
import {
  deleteSetting,
  setSetting,
  type SettingKey,
} from "@/lib/settings-store";
import { PROVIDER_CATALOG, type Provider } from "@/lib/api-providers";
import type { ActiveProvider } from "@/lib/api-keys";
import { encrypt } from "@/lib/crypto";
import { guardAction } from "@/lib/action-guard";

const ALLOWED_KEYS: Record<Provider, SettingKey> = {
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

export async function saveApiKey(
  provider: Provider,
  formData: FormData,
): Promise<void> {
  await guardAction("settings", formData.get("clientId"));
  const key = ALLOWED_KEYS[provider];
  if (!key) return;
  const raw = String(formData.get("value") ?? "").trim();
  if (raw === "") {
    await deleteSetting(key);
  } else {
    // Encrypt before persisting — see lib/crypto.ts
    await setSetting(key, encrypt(raw));
  }
  revalidatePath("/settings");
  revalidatePath("/ai-visibility");
}

export async function saveOllamaUrl(formData: FormData): Promise<void> {
  await guardAction("settings", formData.get("clientId"));
  const raw = String(formData.get("value") ?? "").trim();
  if (raw === "") {
    await deleteSetting("api.ollama_url");
  } else {
    await setSetting("api.ollama_url", raw.replace(/\/+$/, ""));
  }
  revalidatePath("/settings");
  revalidatePath("/ai-visibility");
}

export async function setActiveProvider(
  provider: ActiveProvider,
): Promise<void> {
  await guardAction("settings");
  // From the catalog. A hand-written list here had missed five providers,
  // and picking one of them did nothing.
  const allowed: ActiveProvider[] = ["mcp", ...PROVIDER_CATALOG.map((p) => p.id)];
  if (!allowed.includes(provider)) return;
  await setSetting("ai.active_provider", provider);
  revalidatePath("/settings");
  revalidatePath("/ai-visibility");
  revalidatePath("/", "layout");
}

export async function setCreditSaverEnabled(enabled: boolean): Promise<void> {
  await guardAction("settings");
  await setSetting("ai.credit_saver.enabled", enabled);
  revalidatePath("/settings");
}
