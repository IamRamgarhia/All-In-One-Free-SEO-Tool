"use server";

import { revalidatePath } from "next/cache";
import {
  importBingBacklinks,
  type BingImportResult,
} from "@/lib/backlink-import-bing";
import { guardAction } from "@/lib/action-guard";
import { seesEveryClient } from "@/lib/client-scope";
import { EVERY_CLIENT_ONLY } from "@/lib/workspace-key";

export async function importBingBacklinksAction(
  clientId: number,
): Promise<BingImportResult> {
  await guardAction("edit", clientId);
  // The Bing site is found by the client's address, which a member can
  // change, so seeing this one client is not enough.
  if (!(await seesEveryClient())) {
    return {
      ok: false,
      added: 0,
      updated: 0,
      scannedPages: 0,
      error: EVERY_CLIENT_ONLY,
    };
  }

  const result = await importBingBacklinks(clientId);
  if (result.ok) {
    revalidatePath(`/backlinks/c/${clientId}`);
    revalidatePath("/backlinks");
  }
  return result;
}
