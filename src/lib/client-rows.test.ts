/**
 * Rows without a client are shown to the whole team, so what a background
 * job learns about one client has to be saved under that client.
 */

import { beforeAll, expect, it, vi } from "vitest";
import { eq, isNull } from "drizzle-orm";
import { db } from "@/db/client";
import { activityLog, clients, keywords, robotsSnapshots } from "@/db/schema";

const serp = vi.hoisted(() => ({ hasSnippet: false }));
vi.mock("./serp-scanner", () => ({
  scanSerp: async () => ({
    ok: true,
    topResults: [],
    aiOverviewPresent: false,
    aiOverviewSources: [],
    paaQuestions: [],
    featuredSnippet: serp.hasSnippet ? { url: "https://a.example", text: "t" } : null,
  }),
}));
const { logActivity } = await import("./activity");
const { snapshotRobots } = await import("./robots-snapshots");
const { assignAlertsToClients, captureSerpSnapshot } = await import("./serp-feature-tracker");

let clientId = 0;
beforeAll(() => {
  clientId = db
    .insert(clients)
    .values({ name: "c", url: "https://a.example" })
    .returning()
    .get().id;
});

it("saves a client's robots.txt under the client, earlier copies included", async () => {
  let body = "one";
  vi.stubGlobal("fetch", async () => new Response(body));
  const owners = () => db.select().from(robotsSnapshots).all().map((r) => r.clientId);

  await snapshotRobots("a.example", null);
  expect(owners()).toEqual([null]);
  expect(await snapshotRobots("https://www.a.example/", clientId)).toMatchObject({ changed: false });
  expect(owners()).toEqual([clientId]);
  body = "two";
  expect(await snapshotRobots("a.example", clientId)).toMatchObject({ changed: true });
  expect(owners()).toEqual([clientId, clientId]);
});

it("compares a copy taken by hand only with what the person may see", async () => {
  vi.stubGlobal("fetch", async () => new Response("same"));
  const own = isNull(robotsSnapshots.clientId);
  await snapshotRobots("b.example", clientId);
  expect(await snapshotRobots("b.example", null)).toMatchObject({ changed: false });
  expect(await snapshotRobots("b.example", null, own)).toMatchObject({ changed: true, first: true });
  expect(await snapshotRobots("b.example", null, own)).toMatchObject({ changed: false });
});

it("records the same event once for each client", async () => {
  const event = { kind: "rank.changed", message: "same words" } as const;
  for (const id of [null, clientId, clientId, null]) await logActivity({ ...event, clientId: id });
  const saved = db.select().from(activityLog).where(eq(activityLog.message, event.message)).all();
  expect(saved.map((a) => a.clientId)).toEqual([null, clientId]);
  db.delete(activityLog).run();
});

it("files a change on a keyword's results page under the keyword's client", async () => {
  const keyword = db.insert(keywords).values({ clientId, query: "q" }).returning().get();
  const alerts = () => db.select().from(activityLog).all().map((a) => a.clientId);

  await captureSerpSnapshot({ query: "q", keywordId: keyword.id });
  serp.hasSnippet = true;
  await captureSerpSnapshot({ query: "q", keywordId: keyword.id });
  expect(alerts()).toEqual([clientId]);

  // As they were written before.
  db.update(activityLog).set({ clientId: null }).run();
  await assignAlertsToClients();
  expect(alerts()).toEqual([clientId]);
});
