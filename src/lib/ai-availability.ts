import { configuredProviders } from "./api-keys";
import { getSetting } from "./settings-store";

/**
 * Is AI usable at all, by any route?
 *
 * One definition, because there are two ways to have AI and code that
 * knew about only one of them was already wrong: the "Connect an AI
 * provider" prompt tested for API keys alone, so it kept nagging
 * somebody whose Claude subscription was connected and working. Being
 * told to set up a thing you have already set up reads as the app being
 * broken.
 */
export type AiAvailability = {
  /**
   * Can THIS APP call a model?
   *
   * A key or Ollama does that, and so does a chat app that is waiting
   * for work right now (`listening`). One that is merely connected does
   * not: MCP cannot wake it up, so a page would wait on nobody.
   */
  available: boolean;
  /** A provider key is saved. */
  hasKey: boolean;
  /** A chat app has connected over MCP recently. Not the same thing. */
  hasSubscription: boolean;
  /** What connected, in its own words — e.g. "claude-ai 0.1.0". */
  client: string | null;
  /** A chat app is waiting for work, so AI pages run through it now. */
  listening?: boolean;
};

/** Matches the window used by the Settings badge. */
const CONNECTED_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

export async function getAiAvailability(): Promise<AiAvailability> {
  const { ids } = await configuredProviders().catch(() => ({
    ids: [] as string[],
    byId: {} as Record<string, string>,
  }));

  const lastSeen = await getSetting<string>("mcp.last_seen_at").catch(() => null);
  const client = (await getSetting<string>("mcp.last_client").catch(() => null)) ?? null;

  const seenMs = lastSeen ? Date.parse(lastSeen) : NaN;
  const hasSubscription =
    Number.isFinite(seenMs) && Date.now() - seenMs < CONNECTED_WINDOW_MS;

  const { workerListening } = await import("./mcp-ai/queue");
  const listening = await workerListening().catch(() => false);

  return {
    available: ids.length > 0 || listening,
    listening,
    hasKey: ids.length > 0,
    hasSubscription,
    client: hasSubscription ? client : null,
  };
}

export { clientToTab } from "./mcp-clients";
