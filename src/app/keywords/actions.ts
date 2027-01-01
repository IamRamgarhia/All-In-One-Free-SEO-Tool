"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { clients, keywords } from "@/db/schema";
import { keywordMarket } from "@/lib/site-market";
import { researchKeywords } from "@/lib/keyword-research";
import { SUGGESTIONS_REFUSED } from "@/lib/search-suggest";
import { normaliseCountry } from "@/lib/countries";
import { guardAction } from "@/lib/action-guard";

export type ResearchActionResult =
  | {
      ok: true;
      seed: string;
      country: string;
      source: "google" | "youtube" | "reddit" | "wikipedia";
      suggestions: Array<{
        query: string;
        intent: "informational" | "commercial" | "transactional" | "navigational";
        wordCount: number;
        isLongTail: boolean;
        /** Measured Bing impressions. Undefined = not looked up / no data. */
        bingVolume?: number;
      }>;
      /** Which provider supplied the volumes, or null if none were fetched. */
      volumeSource: "bing" | null;
    }
  | { ok: false; error: string };

export async function researchAction(
  _prev: ResearchActionResult | null,
  formData: FormData,
): Promise<ResearchActionResult> {
  await guardAction("edit", formData.get("clientId"));
  const seed = String(formData.get("seed") ?? "").trim();
  // normaliseCountry maps the "UK" the old form used onto GB, and
  // refuses anything a search engine would not accept.
  const country = normaliseCountry(String(formData.get("country") ?? "US"));
  const expand = formData.get("expand") === "on";
  const modeRaw = String(formData.get("mode") ?? "none");
  const mode: "none" | "alphabet" | "lsi" =
    modeRaw === "alphabet" || modeRaw === "lsi" ? modeRaw : "none";
  const sourceRaw = String(formData.get("source") ?? "google");
  const source: "google" | "youtube" | "reddit" | "wikipedia" =
    sourceRaw === "youtube" || sourceRaw === "reddit" || sourceRaw === "wikipedia"
      ? sourceRaw
      : "google";

  if (seed.length < 2) {
    return { ok: false, error: "Enter at least 2 characters." };
  }
  if (seed.length > 100) {
    return { ok: false, error: "Seed is too long." };
  }

  try {
    const r = await researchKeywords(seed, { country, expand, mode, source });
    if (source === "google" && r.suggestionsFrom === null) {
      return { ok: false, error: SUGGESTIONS_REFUSED };
    }
    return {
      ok: true,
      seed: r.seed,
      country: r.country,
      source: r.source,
      suggestions: r.suggestions,
      volumeSource: r.volumeSource,
    };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

export async function trackKeyword(formData: FormData) {
  await guardAction("edit", formData.get("clientId"));
  const clientId = Number(formData.get("clientId"));
  const query = String(formData.get("query") ?? "").trim();
  const device = (String(formData.get("device") ?? "desktop") as
    | "desktop"
    | "mobile") || "desktop";

  if (!Number.isFinite(clientId) || clientId <= 0) return;
  if (!query) return;

  // Skip if same client+query already tracked
  const existing = await db
    .select({ id: keywords.id })
    .from(keywords)
    .where(and(eq(keywords.clientId, clientId), eq(keywords.query, query)))
    .limit(1);
  if (existing.length > 0) {
    revalidatePath("/keywords");
    return;
  }

  const [client] = await db
    .select({ country: clients.country, language: clients.language })
    .from(clients)
    .where(eq(clients.id, clientId))
    .limit(1);
  if (!client) return;

  await db.insert(keywords).values({
    clientId,
    query,
    ...keywordMarket(client, {
      country: String(formData.get("country") ?? ""),
      language: String(formData.get("language") ?? ""),
    }),
    device,
  });

  revalidatePath("/keywords");
  revalidatePath(`/clients/${clientId}`);
  revalidatePath("/");
}

export async function untrackKeyword(keywordId: number) {
  await guardAction("edit");
  if (!Number.isFinite(keywordId) || keywordId <= 0) return;
  const [row] = await db
    .select({ clientId: keywords.clientId })
    .from(keywords)
    .where(eq(keywords.id, keywordId))
    .limit(1);
  // Already removed, perhaps in another tab: the page still has to refresh.
  if (row) {
    await guardAction("edit", row.clientId);
    await db.delete(keywords).where(eq(keywords.id, keywordId));
  }
  revalidatePath("/keywords");
  revalidatePath("/");
}
