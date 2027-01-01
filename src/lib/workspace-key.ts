/**
 * Tools that read with one key for the whole workspace.
 *
 * The Bing and Yandex keys open every site on that account, and neither
 * says which client a site belongs to. So both are only for people who see
 * every client, and so is what these tools saved.
 */

import { and, notInArray, type SQL } from "drizzle-orm";
import { toolRuns } from "@/db/schema";
import { rowScope } from "./client-scope";

const WORKSPACE_KEY_TOOLS = ["bing", "yandex"];

export const EVERY_CLIENT_ONLY =
  "This uses one key for the whole workspace, so it is only for people who see every client. Ask the workspace owner or a manager.";

/** `rowScope()` for saved tool runs. Needs a request, like `rowScope()`. */
export async function toolRunScope(): Promise<SQL | undefined> {
  const own = await rowScope(toolRuns.clientId);
  // Whatever client such a run was filed under, the site in it may be another's.
  return own && and(own, notInArray(toolRuns.toolId, WORKSPACE_KEY_TOOLS));
}
