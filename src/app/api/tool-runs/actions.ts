"use server";

import { revalidatePath } from "next/cache";
import {
  clearToolRuns,
  deleteToolRun,
  listToolRuns,
  toggleRunPin,
} from "@/lib/tool-runs";
import type { ToolRun } from "@/db/schema";
import { guardAction } from "@/lib/action-guard";
import { guardRow } from "@/lib/guard-row";
import { toolRunScope } from "@/lib/workspace-key";
import { toolRuns } from "@/db/schema";

/** Server-side fetcher used by the <RecentRuns> client component. */
export async function fetchRecentRuns(opts: {
  toolId: string;
  clientId?: number | null;
  limit?: number;
}): Promise<ToolRun[]> {
  await guardAction("read", opts?.clientId);
  return listToolRuns({ ...opts, scope: await toolRunScope() });
}

export async function deleteRunAction(
  id: number,
  toolId: string,
): Promise<void> {
  await guardRow("edit", toolRuns, id);
  await deleteToolRun(id, await toolRunScope());
  revalidatePath(`/tools/${toolId}`);
  revalidatePath("/history");
}

export async function togglePinAction(
  id: number,
  toolId: string,
): Promise<void> {
  await guardRow("edit", toolRuns, id);
  await toggleRunPin(id, await toolRunScope());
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
    scope: await toolRunScope(),
  });
  revalidatePath(`/tools/${toolId}`);
  revalidatePath("/history");
  return count;
}
