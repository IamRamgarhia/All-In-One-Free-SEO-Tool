"use server";

import { revalidatePath } from "next/cache";
import {
  clearToolRuns,
  deleteToolRun,
  listToolRuns,
  togglePin,
} from "@/lib/tool-runs";
import type { ToolRun } from "@/db/schema";
import { guardAction } from "@/lib/action-guard";
import { rowScope } from "@/lib/client-scope";
import { guardRow } from "@/lib/guard-row";
import { toolRuns } from "@/db/schema";

/** Server-side fetcher used by the <RecentRuns> client component. */
export async function fetchRecentRuns(opts: {
  toolId: string;
  clientId?: number | null;
  limit?: number;
}): Promise<ToolRun[]> {
  await guardAction("read", opts?.clientId);
  return listToolRuns({ ...opts, scope: await rowScope(toolRuns.clientId) });
}

export async function deleteRunAction(
  id: number,
  toolId: string,
): Promise<void> {
  await guardRow("edit", toolRuns, id);
  await deleteToolRun(id);
  revalidatePath(`/tools/${toolId}`);
  revalidatePath("/history");
}

export async function togglePinAction(
  id: number,
  toolId: string,
): Promise<void> {
  await guardRow("edit", toolRuns, id);
  await togglePin(id);
  revalidatePath(`/tools/${toolId}`);
  revalidatePath("/history");
}

export async function clearAllRunsForTool(
  toolId: string,
  clientId?: number | null,
): Promise<number> {
  await guardAction("edit", clientId);
  const count = await clearToolRuns({
    toolId,
    clientId,
    scope: await rowScope(toolRuns.clientId),
  });
  revalidatePath(`/tools/${toolId}`);
  revalidatePath("/history");
  return count;
}
