"use server";

import { revalidatePath } from "next/cache";
import { guardAction } from "@/lib/action-guard";
import { FEEDBACK_CARD_KEY } from "@/lib/feedback";
import { setSetting } from "@/lib/settings-store";

/** Close the dashboard card for good. The menu keeps the same form. */
export async function hideFeedbackCard(): Promise<void> {
  await guardAction("edit");
  await setSetting(FEEDBACK_CARD_KEY, true);
  revalidatePath("/");
}
