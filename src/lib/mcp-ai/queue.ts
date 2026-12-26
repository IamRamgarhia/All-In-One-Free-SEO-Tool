/**
 * The connected chat app as this app's AI provider.
 *
 * MCP only lets a client call a server, so the app cannot call Claude. It
 * can leave work where Claude will find it: a page that needs text writes
 * a request here and waits, the chat app takes it with
 * `wait_for_ai_requests`, writes the text, and hands it back with
 * `answer_ai_request`.
 *
 * That needs a chat session that is actually waiting. `workerListening`
 * says whether one is, so a page can fail at once with the fix instead of
 * hanging for minutes on nobody.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { and, asc, eq, gt, inArray, lt, or } from "drizzle-orm";
import { db } from "@/db/client";
import { aiRequests, type AiRequestRow } from "@/db/schema";
import { getSetting, setSetting } from "@/lib/settings-store";

const SEEN_KEY = "mcp.worker_seen_at";
/** Long enough to write an answer and come back for the next one. */
const SEEN_WINDOW_MS = 90_000;
/** Untouched for this long with nobody listening: give up. */
const UNCLAIMED_GRACE_MS = 15_000;
/** Taken but never answered: the session died, so offer it again. */
const RECLAIM_MS = 120_000;
/** A chat app reads and writes at its own pace; API timeouts are too short. */
const MIN_WAIT_MS = 240_000;
const KEEP_MS = 24 * 60 * 60 * 1000;
const POLL_MS = 400;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function noteWorker(): Promise<void> {
  await setSetting(SEEN_KEY, Date.now()).catch(() => undefined);
}

const insideToolCall = new AsyncLocalStorage<true>();

/**
 * Runs an MCP tool so that nothing in it asks the chat app for text.
 *
 * The chat that called run_agent is waiting for run_agent to finish, so it
 * cannot also write what run_agent asks for: each would wait on the other
 * until the timeout.
 */
export function duringToolCall<T>(fn: () => T): T {
  return insideToolCall.run(true, fn);
}

/** Is a chat app waiting for work, or writing an answer, right now? */
export async function workerListening(now = Date.now()): Promise<boolean> {
  if (insideToolCall.getStore()) return false;
  const seen = Number(await getSetting<number>(SEEN_KEY));
  if (Number.isFinite(seen) && seen > 0 && now - seen < SEEN_WINDOW_MS) return true;
  const busy = db
    .select({ id: aiRequests.id })
    .from(aiRequests)
    .where(
      and(
        eq(aiRequests.status, "claimed"),
        gt(aiRequests.claimedAt, now - RECLAIM_MS),
      ),
    )
    .limit(1)
    .all();
  return busy.length > 0;
}

export type AskResult =
  | { ok: true; text: string; answeredBy: string | null }
  | { ok: false; reason: "not_listening" | "timeout" };

export type AskOptions = {
  system: string;
  user: string;
  maxTokens: number;
  timeoutMs: number;
  feature?: string;
  clientId?: number | null;
  images?: { mimeType: string; base64: string }[];
};

/** Queue one request and wait for the chat app to answer it. */
export async function askConnectedApp(
  opts: AskOptions,
  pollMs = POLL_MS,
  minWaitMs = MIN_WAIT_MS,
): Promise<AskResult> {
  const start = Date.now();
  db.delete(aiRequests).where(lt(aiRequests.createdAt, start - KEEP_MS)).run();

  const hash = createHash("sha256")
    .update(JSON.stringify([opts.system, opts.user, opts.images ?? []]))
    .digest("hex");

  // The page gave up last time and the answer arrived afterwards. Pressing
  // the button again should show it, not ask for the same work twice.
  const [late] = db
    .select()
    .from(aiRequests)
    .where(and(eq(aiRequests.hash, hash), eq(aiRequests.status, "late")))
    .limit(1)
    .all();
  if (late?.answer) {
    db.delete(aiRequests).where(eq(aiRequests.id, late.id)).run();
    return { ok: true, text: late.answer, answeredBy: late.answeredBy };
  }

  if (!(await workerListening())) return { ok: false, reason: "not_listening" };

  const expiresAt = start + Math.max(opts.timeoutMs, minWaitMs);
  const [{ id }] = db
    .insert(aiRequests)
    .values({
      hash,
      feature: opts.feature ?? "general",
      clientId: opts.clientId ?? null,
      system: opts.system,
      user: opts.user,
      images: opts.images?.length ? opts.images : null,
      maxTokens: opts.maxTokens,
      createdAt: start,
      expiresAt,
    })
    .returning({ id: aiRequests.id })
    .all();

  /** Only if still untouched, so a claim that lands now is not lost. */
  const withdraw = () =>
    db
      .delete(aiRequests)
      .where(and(eq(aiRequests.id, id), eq(aiRequests.status, "pending")))
      .run().changes > 0;

  while (Date.now() < expiresAt) {
    await sleep(pollMs);
    const [row] = db.select().from(aiRequests).where(eq(aiRequests.id, id)).all();
    if (!row) return { ok: false, reason: "timeout" };
    if (row.status === "answered" && row.answer) {
      db.delete(aiRequests).where(eq(aiRequests.id, id)).run();
      return { ok: true, text: row.answer, answeredBy: row.answeredBy };
    }
    if (
      row.status === "pending" &&
      Date.now() - start > UNCLAIMED_GRACE_MS &&
      !(await workerListening()) &&
      withdraw()
    ) {
      return { ok: false, reason: "not_listening" };
    }
  }

  if (!withdraw()) {
    db.update(aiRequests)
      .set({ status: "abandoned" })
      .where(and(eq(aiRequests.id, id), eq(aiRequests.status, "claimed")))
      .run();
  }
  return { ok: false, reason: "timeout" };
}

/** Take up to `max` requests. One UPDATE, so two sessions cannot share one. */
export function claimRequests(max: number, now = Date.now()): AiRequestRow[] {
  const free = or(
    eq(aiRequests.status, "pending"),
    and(eq(aiRequests.status, "claimed"), lt(aiRequests.claimedAt, now - RECLAIM_MS)),
  );
  const next = db
    .select({ id: aiRequests.id })
    .from(aiRequests)
    .where(and(free, gt(aiRequests.expiresAt, now)))
    .orderBy(asc(aiRequests.createdAt))
    .limit(max);
  return db
    .update(aiRequests)
    .set({ status: "claimed", claimedAt: now })
    .where(and(inArray(aiRequests.id, next), free))
    .returning()
    .all();
}

/** Hold the call open until there is work, the time is up, or the client left. */
export async function waitForRequests(opts: {
  waitMs: number;
  max: number;
  signal?: AbortSignal;
}): Promise<AiRequestRow[]> {
  const until = Date.now() + opts.waitMs;
  let noted = 0;
  for (;;) {
    // Nobody left to hand it to: claiming now would lose the request.
    if (opts.signal?.aborted) return [];
    if (Date.now() - noted > 5_000) {
      await noteWorker();
      noted = Date.now();
    }
    const rows = claimRequests(opts.max);
    if (rows.length > 0 || Date.now() >= until) return rows;
    await sleep(POLL_MS);
  }
}

export type AnswerResult =
  | { ok: true; late: boolean }
  | { ok: false; error: string };

export async function answerRequest(
  id: number,
  text: string,
  answeredBy: string | null,
): Promise<AnswerResult> {
  await noteWorker();
  const answer = text.trim();
  if (!answer) return { ok: false, error: "The answer was empty. Send the finished text." };

  const [row] = db.select().from(aiRequests).where(eq(aiRequests.id, id)).all();
  if (!row) {
    return {
      ok: false,
      error: `Request ${id} is gone: it was already answered, or the page stopped waiting. Carry on with the next one.`,
    };
  }
  if (row.status === "answered" || row.status === "late") {
    return { ok: false, error: `Request ${id} was already answered. Carry on with the next one.` };
  }
  const late = row.status === "abandoned" || Date.now() > row.expiresAt;
  db.update(aiRequests)
    .set({ status: late ? "late" : "answered", answer, answeredBy })
    .where(eq(aiRequests.id, id))
    .run();
  // Still working through the batch: do not offer the rest to anyone else.
  db.update(aiRequests)
    .set({ claimedAt: Date.now() })
    .where(eq(aiRequests.status, "claimed"))
    .run();
  return { ok: true, late };
}
