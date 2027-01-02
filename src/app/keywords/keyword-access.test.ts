import { beforeEach, expect, it, vi } from "vitest";
import { db } from "@/db/client";
import { clients, keywordRankings, keywords } from "@/db/schema";

/**
 * These actions take a keyword's id, which says nothing about whose client
 * it is, so each has to look that up before it checks access.
 */

let allowed = 0;
vi.mock("@/lib/action-guard", () => ({
  guardAction: async (_need: string, clientId?: number) => {
    if (clientId !== undefined && clientId !== allowed) throw new Error("Client not found.");
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/rank-resolve", () => ({ resolveRank: async () => ({ error: "not reached", position: null }) }));
vi.mock("@/lib/serp-scanner", () => ({ scanSerp: async () => ({ ok: false, error: "not reached" }) }));

const { untrackKeyword } = await import("./actions");
const { checkRankAction, clearRankHistoryAction } = await import("./rank-actions");
const serp = await import("./serp-actions");

let mine: number;
let theirs: number;
const count = () => [db.select().from(keywords).all().length, db.select().from(keywordRankings).all().length];

beforeEach(() => {
  db.delete(clients).run();
  [mine, theirs] = ["a", "b"].map((name) => {
    const c = db.insert(clients).values({ name, url: `https://${name}.example` }).returning().get();
    const kw = db.insert(keywords).values({ clientId: c.id, query: name }).returning().get();
    db.insert(keywordRankings).values({ keywordId: kw.id, position: 4 }).run();
    if (name === "a") allowed = c.id;
    return kw.id;
  });
});

it("refuses a keyword of a client the user cannot see", async () => {
  await expect(untrackKeyword(theirs)).rejects.toThrow("Client not found.");
  await expect(checkRankAction(theirs)).rejects.toThrow("Client not found.");
  await expect(clearRankHistoryAction([mine, theirs])).rejects.toThrow("Client not found.");
  await expect(serp.runSerpScan(theirs)).rejects.toThrow("Client not found.");
  expect(count()).toEqual([2, 2]);
});

it("still works on the user's own clients", async () => {
  await clearRankHistoryAction([mine]);
  expect(count()).toEqual([2, 1]);
  await untrackKeyword(mine);
  expect(count()).toEqual([1, 1]);
});
