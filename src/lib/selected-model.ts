import type { ActiveProvider } from "./api-keys";
import { savedOrDefaultModel } from "./ai-model-presets";
import { getSetting } from "./settings-store";

/**
 * The model a call to this provider should use.
 *
 * What the screen's own picker asked for, then what the user chose in
 * Settings, then the provider's first preset. The saved choice is skipped
 * when it belongs to another provider.
 */
export async function selectedModelFor(
  provider: ActiveProvider,
  override?: string,
): Promise<string> {
  const asked = override?.trim();
  if (asked) return asked;
  return savedOrDefaultModel(provider, await getSetting<string>("ai.default_model"));
}
