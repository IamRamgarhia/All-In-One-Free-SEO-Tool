"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db/client";
import { clients } from "@/db/schema";
import { listGscProperties, listGa4Properties } from "@/lib/google-oauth";
import { guardAction } from "@/lib/action-guard";
import { mayUseLink, NOT_YOURS, ownLinks } from "@/lib/shared-google";

export type FetchPropertiesResult =
  | {
      ok: true;
      gsc: { siteUrl: string; permissionLevel: string }[];
      ga4: { id: string; displayName: string; accountName: string }[];
    }
  | { ok: false; error: string };

export async function fetchGoogleProperties(): Promise<FetchPropertiesResult> {
  await guardAction("read");
  try {
    const [gsc, ga4] = await Promise.all([
      listGscProperties().catch(() => []),
      listGa4Properties().catch(() => []),
    ]);
    const ownGsc = await ownLinks("gscProperty");
    const ownGa4 = await ownLinks("ga4PropertyId");
    return {
      ok: true,
      gsc: gsc.filter((g) => ownGsc(g.siteUrl)).map((g) => ({
        siteUrl: g.siteUrl,
        permissionLevel: g.permissionLevel,
      })),
      ga4: ga4.filter((p) => ownGa4(p.id)).map((p) => ({
        id: p.id,
        displayName: p.displayName,
        accountName: p.accountName,
      })),
    };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

export async function saveGoogleProperties(opts: {
  clientId: number;
  gscProperty: string | null;
  ga4PropertyId: string | null;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  await guardAction("edit", opts?.clientId);
  if (!Number.isFinite(opts.clientId) || opts.clientId < 1) {
    return { ok: false, error: "Invalid client" };
  }
  for (const link of ["gscProperty", "ga4PropertyId"] as const) {
    const value = opts[link];
    if (value && !(await mayUseLink(link, value))) {
      return { ok: false, error: NOT_YOURS };
    }
  }
  await db
    .update(clients)
    .set({
      gscProperty: opts.gscProperty,
      ga4PropertyId: opts.ga4PropertyId,
      updatedAt: new Date(),
    })
    .where(eq(clients.id, opts.clientId));
  revalidatePath(`/clients/${opts.clientId}`);
  return { ok: true };
}
