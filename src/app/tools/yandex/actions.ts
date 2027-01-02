"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { guardAction } from "@/lib/action-guard";
import { seesEveryClient } from "@/lib/client-scope";
import { EVERY_CLIENT_ONLY } from "@/lib/workspace-key";
import { saveToolRun } from "@/lib/tool-runs";
import {
  getYandexReport,
  listYandexSites,
  readPastedToken,
  saveYandexToken,
  type YandexReport,
  type YandexSite,
} from "@/lib/yandex-webmaster";

export type ConnectState = { error: string } | null;

export async function connectYandex(
  _prev: ConnectState,
  formData: FormData,
): Promise<ConnectState> {
  await guardAction("settings");
  const token = readPastedToken(String(formData.get("token") ?? ""));
  if (!token) {
    return { error: "That doesn't look like a Yandex token. Copy it again and paste it here." };
  }
  await saveYandexToken(token);
  revalidatePath("/tools/yandex");
  return null;
}

export async function disconnectYandex(): Promise<void> {
  await guardAction("settings");
  await saveYandexToken(null);
  revalidatePath("/tools/yandex");
}

export async function fetchYandexSites(): Promise<
  { ok: true; sites: YandexSite[] } | { ok: false; error: string }
> {
  await guardAction("read");
  if (!(await seesEveryClient())) return { ok: false, error: EVERY_CLIENT_ONLY };
  try {
    return { ok: true, sites: await listYandexSites() };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

const schema = z.object({
  hostId: z.string().trim().min(3).max(300),
  days: z.enum(["default", "28", "90"]),
});

export type YandexState =
  | { ok: true; report: YandexReport }
  | { ok: false; error: string }
  | null;

export async function fetchYandexReport(
  _prev: YandexState,
  formData: FormData,
): Promise<YandexState> {
  await guardAction("read");
  if (!(await seesEveryClient())) return { ok: false, error: EVERY_CLIENT_ONLY };
  const parsed = schema.safeParse({
    hostId: formData.get("hostId"),
    days: formData.get("days"),
  });
  if (!parsed.success) return { ok: false, error: "Pick a site from the list." };
  const { hostId, days } = parsed.data;
  try {
    const report = await getYandexReport({
      hostId,
      days: days === "default" ? null : Number(days),
    });
    await saveToolRun({
      toolId: "yandex",
      label: `Yandex · ${hostId}`,
      input: { hostId, days },
      result: { ok: true, report },
    }).catch(() => undefined);
    return { ok: true, report };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}
