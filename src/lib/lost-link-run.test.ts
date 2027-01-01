import { beforeEach, expect, it, vi } from "vitest";
import { db } from "@/db/client";
import { backlinks, clients, tasks } from "@/db/schema";

const reply = vi.hoisted(() => ({ status: 200, html: "" }));
const blocked = "https://blocked.example/";
vi.mock("./url-guard", () => ({
  guardedFetch: async (url: string) =>
    url.startsWith(blocked)
      ? new Response("", { status: 403 })
      : new Response(reply.html, { status: reply.status }),
}));
const { linkPresent, runLostLinkCheck } = await import("./lost-link-check");
const { setSetting } = await import("./settings-store");

beforeEach(async () => {
  await setSetting("lost_link_runner.last_run", 0);
  db.delete(clients).run();
  const { id } = db
    .insert(clients)
    .values({ name: "mine", url: "https://www.mine.example/" })
    .returning()
    .get();
  // One miss already: the next one calls it lost.
  db.insert(backlinks)
    .values({
      clientId: id,
      sourceUrl: "https://blog.example/",
      sourceDomain: "blog.example",
      targetUrl: "https://www.mine.example/",
      missStreak: 1,
      lastSeen: new Date(0),
    })
    .run();
});
const link = () => db.select().from(backlinks).get();

it("finds a link to the www address", async () => {
  Object.assign(reply, { status: 200, html: '<a href="https://www.mine.example/">us</a>' });
  expect(await runLostLinkCheck()).toEqual({ checked: 1, lost: 0 });
  expect(link()).toMatchObject({ status: "active", missStreak: 0 });
  expect(linkPresent("<a href='//www.mine.example'>", "mine.example")).toBe(true);
  expect(linkPresent('<a href="https://mineXexample/">', "mine.example")).toBe(false);
});

it.each([403, 429, 503])("does not hold a page that answers %i against the link", async (status) => {
  Object.assign(reply, { status, html: "blocked" });
  expect(await runLostLinkCheck()).toEqual({ checked: 0, lost: 0 });
  expect(link()).toMatchObject({ status: "active", missStreak: 1 });
  expect(db.select().from(tasks).all()).toEqual([]);
});

it("checks a link it missed once before the rest", async () => {
  // In random order alone, a second look could take months to come.
  Object.assign(reply, { status: 200, html: '<a href="https://mine.example/">us</a>' });
  const { clientId, targetUrl } = link()!;
  for (let i = 0; i < 400; i++)
    db.insert(backlinks)
      .values({
        clientId,
        targetUrl,
        sourceUrl: `https://fine.example/${i}`,
        sourceDomain: "x",
        lastSeen: new Date(0),
        missStreak: i < 10 ? 1 : 0,
      })
      .run();
  expect((await runLostLinkCheck()).checked).toBe(100);
  expect(db.select().from(backlinks).all().filter((l) => l.missStreak > 0)).toEqual([]);
});

it("does not ask twice for the same lost link", async () => {
  Object.assign(reply, { status: 404, html: "" });
  await runLostLinkCheck();
  db.update(backlinks).set({ status: "active", lastSeen: new Date(0) }).run();
  await setSetting("lost_link_runner.last_run", 0);
  await runLostLinkCheck();
  expect(db.select().from(tasks).all()).toHaveLength(1);
});

it("gets to the other links when many pages are blocked for good", async () => {
  // A run takes 100. Oldest first, the blocked ones would fill every run.
  Object.assign(reply, { status: 200, html: '<a href="https://mine.example/">us</a>' });
  const { clientId, targetUrl } = link()!;
  const add = (sourceUrl: string, lastSeen: number) =>
    db
      .insert(backlinks)
      .values({ clientId, targetUrl, sourceUrl, sourceDomain: "x", lastSeen: new Date(lastSeen) })
      .run();
  for (let i = 0; i < 120; i++) add(`${blocked}${i}`, 0);
  db.update(backlinks).set({ missStreak: 1 }).run();
  for (let i = 0; i < 120; i++) add(`${blocked}new${i}`, 0);
  for (let i = 0; i < 60; i++) add(`https://fine.example/${i}`, 1000);
  // One of them is the link every test starts with.
  expect((await runLostLinkCheck()).checked).toBeGreaterThan(1);
});

it.each([404, 410, 200])("still calls a link lost when its page answers %i without it", async (status) => {
  Object.assign(reply, { status, html: "nothing here" });
  expect(await runLostLinkCheck()).toEqual({ checked: 1, lost: 1 });
  expect(link()).toMatchObject({ status: "lost" });
});
