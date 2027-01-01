import { beforeEach, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { clients, keywordRankings, keywords } from "@/db/schema";

const guardAction = vi.hoisted(() => vi.fn(async (_need: string, _id?: unknown) => {}));
vi.mock("@/lib/action-guard", () => ({ guardAction }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: () => {} }));

const { updateClient } = await import("./actions");

let id: number;

const save = (over: Record<string, string> = {}) => {
  const form = new FormData();
  const fields = { id: String(id), name: "A", url: "https://a.example", country: "RO", language: "ro", ...over };
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  return updateClient(null, form);
};
const client = () => db.select().from(clients).where(eq(clients.id, id)).get();
const readings = () => db.select().from(keywordRankings).all().length;

beforeEach(() => {
  guardAction.mockReset();
  db.delete(clients).run();
  id = db.insert(clients).values({ name: "A", url: "https://a.example" }).returning().get().id;
  const kw = db.insert(keywords).values({ clientId: id, query: "q" }).returning().get();
  db.insert(keywordRankings).values({ keywordId: kw.id, position: 4 }).run();
});

it("checks access to the client the form edits", async () => {
  // It asked about a field this form does not send, so a team member
  // could save any client, including ones they were never given.
  guardAction.mockImplementation(async (_need, asked) => {
    if (String(asked) === String(id)) throw new Error("Client not found.");
  });
  await expect(save({ moveMeasured: "yes" })).rejects.toThrow("Client not found.");
  expect(client()).toMatchObject({ country: "US" });
  expect(readings()).toBe(1);
});

it("saves the market, and deletes readings only when told to", async () => {
  await save();
  expect(client()).toMatchObject({ country: "RO", language: "ro" });
  expect(readings()).toBe(1);

  db.update(clients).set({ country: "US", language: "en" }).run();
  await save({ moveMeasured: "yes" });
  expect(readings()).toBe(0);
});
