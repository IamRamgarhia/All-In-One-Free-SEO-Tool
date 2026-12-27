"use server";

import { revalidatePath } from "next/cache";
import { deleteSetting, setSetting } from "@/lib/settings-store";
import { guardAction } from "@/lib/action-guard";

export async function saveSpeedKey(formData: FormData): Promise<void> {
  await guardAction("settings");
  const key = String(formData.get("key") ?? "").trim();
  if (!key) return;
  await setSetting("api.pagespeed", key);
  revalidatePath("/", "layout");
}

export async function clearSpeedKey(): Promise<void> {
  await guardAction("settings");
  await deleteSetting("api.pagespeed");
  revalidatePath("/", "layout");
}
