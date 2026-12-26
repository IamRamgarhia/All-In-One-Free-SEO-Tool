"use server";

import { z } from "zod";
import {
  discoverBacklinks,
  type DiscoveryResult,
} from "@/lib/backlink-discovery";
import { saveToolRun } from "@/lib/tool-runs";
import { guardAction } from "@/lib/action-guard";

const inputSchema = z.object({
  targetDomain: z.string().trim().min(3).max(255),
  // An unticked box is missing from FormData, and get() gives null for it.
  // This accepted undefined only, so every search with it unticked, the
  // default, ended in "Invalid input".
  skipVerify: z.unknown().transform((v) => v === "on"),
});

export type DiscoveryState =
  | { ok: true; result: DiscoveryResult }
  | { ok: false; error: string };

export async function runBacklinkDiscovery(
  _prev: DiscoveryState | null,
  formData: FormData,
): Promise<DiscoveryState> {
  await guardAction("edit", formData.get("clientId"));
  const parsed = inputSchema.safeParse({
    targetDomain: formData.get("targetDomain"),
    skipVerify: formData.get("skipVerify"),
  });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  try {
    const result = await discoverBacklinks({
      targetDomain: parsed.data.targetDomain,
      skipVerify: parsed.data.skipVerify,
      limit: 80,
    });
    await saveToolRun({
      toolId: "backlink-discovery",
      label: parsed.data.targetDomain,
      input: parsed.data,
      result: { ok: true, result },
    }).catch(() => undefined);
    return { ok: true, result };
  } catch (err) {
    return { ok: false, error: (err as Error).message ?? "Discovery failed" };
  }
}
