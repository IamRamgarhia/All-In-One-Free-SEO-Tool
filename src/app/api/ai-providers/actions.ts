"use server";

import { configuredProviders, getActiveProvider } from "@/lib/api-keys";
import type { ActiveProvider } from "@/lib/api-keys";
import { guardAction } from "@/lib/action-guard";
import { getSetting } from "@/lib/settings-store";

export type ProviderListing = {
  configured: ActiveProvider[];
  active: ActiveProvider | null;
  /** The model chosen in Settings, whichever provider it belongs to. */
  savedModel: string | null;
};

/**
 * Returns the providers the user has keys for, plus which one is currently
 * the workspace default. Safe to call from any client component — no key
 * material is ever exposed.
 */
export async function listConfiguredProviders(): Promise<ProviderListing> {
  await guardAction("settings");
  const cfg = await configuredProviders();
  const active = await getActiveProvider();
  const configured: ActiveProvider[] = [...cfg.ids];
  if (active === "mcp") configured.unshift("mcp");
  const savedModel = (await getSetting<string>("ai.default_model")) ?? null;
  return { configured, active, savedModel };
}
