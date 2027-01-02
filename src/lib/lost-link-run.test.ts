import PDFDocument from "pdfkit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { activityLog, audits, backlinks, clients, tasks } from "@/db/schema";

const reply = vi.hoisted(() => ({ status: 200, html: "", body: null as null | ((signal: AbortSignal) => Response) }));
const blocked = "https://blocked.example/";
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}));
vi.mock("./url-guard", () => ({
  guardedFetch: async (url: string, init: { signal: AbortSignal }) =>
    url.startsWith(blocked)
      ? new Response("", { status: 403 })
      : (reply.body?.(init.signal) ?? new Response(reply.html, { status: reply.status })),
}));
const { linkPresent, runLostLinkCheck } = await import("./lost-link-check");
const { setSetting } = await import("./settings-store");
const { nextActions } = await import("./next-actions");
const { generateReportPdf } = await import("./report-generator");
const { saveSyncPlan } = await import("./backlink-sync");
const { importAhrefsBacklinks, setBacklinkStatus } = await import("@/app/backlinks/actions");

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
beforeEach(async () => {
  reply.body = null;
  await setSetting("lost_link_runner.last_run", 0);
  db.delete(clients).run();
  db.delete(activityLog).run();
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
/** One more link that is due, on a site of its own unless told otherwise. */
const addLink = (sourceUrl: string, more: Partial<typeof backlinks.$inferInsert> = {}) => {
  const { clientId, targetUrl } = link()!;
  const values = { clientId, targetUrl, sourceUrl, sourceDomain: sourceUrl, lastSeen: new Date(0) };
  db.insert(backlinks).values({ ...values, ...more }).run();
};
const neverSeen = { source: "bing_wmt", firstSeen: new Date(0), lastSeen: new Date(0) } as const;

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
  for (let i = 0; i < 400; i++) addLink(`https://fine.example/${i}`, { missStreak: i < 10 ? 1 : 0 });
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
  for (let i = 0; i < 120; i++) addLink(`${blocked}${i}`);
  db.update(backlinks).set({ missStreak: 1 }).run();
  for (let i = 0; i < 120; i++) addLink(`${blocked}new${i}`);
  for (let i = 0; i < 60; i++) addLink(`https://fine.example/${i}`, { lastSeen: new Date(1000) });
  // One of them is the link every test starts with.
  expect((await runLostLinkCheck()).checked).toBeGreaterThan(1);
});

it.each([404, 410, 200])("still calls a link lost when its page answers %i without it", async (status) => {
  Object.assign(reply, { status, html: "nothing here" });
  expect(await runLostLinkCheck()).toEqual({ checked: 1, lost: 1 });
  expect(link()).toMatchObject({ status: "lost" });
});

/** What the two places that speak of lost links say about the test's client. */
async function told() {
  const { clientId } = link()!;
  // Without an audit, the only advice is to run one.
  db.insert(audits).values({ clientId, kind: "crawler", status: "completed", completedAt: new Date() }).run();
  const text = vi.spyOn(PDFDocument.prototype, "text");
  await generateReportPdf(clientId);
  const printed = text.mock.calls.map(([line]) => String(line));
  return {
    report: printed.some((line) => line.includes("blog.example")),
    advice: (await nextActions({ limit: 100 })).some((a) => a.id.startsWith("lost-links-")),
    lastSeen: printed.find((line) => line.includes("last seen")),
  };
}

it.each(["bing_wmt", "ahrefs_wmt"] as const)("makes no news of a link only %s ever saw", async (source) => {
  // Somebody else's list can be old: this is no proof that anything was lost.
  db.update(backlinks).set({ ...neverSeen, source }).run();
  Object.assign(reply, { status: 200, html: "nothing here" });
  expect(await runLostLinkCheck()).toEqual({ checked: 1, lost: 1 });
  expect(link()).toMatchObject({ status: "lost" });
  expect(db.select().from(tasks).all()).toEqual([]);
  expect(db.select().from(activityLog).all()).toMatchObject([
    { level: "info", message: expect.stringContaining("imported link") },
  ]);
  expect(await told()).toMatchObject({ report: false, advice: false });
});

it("knows that a link from an Ahrefs file was never seen here", async () => {
  const { clientId } = link()!;
  db.delete(backlinks).run();
  const csv = "Referring page URL,Target URL\nhttps://blog.example/,https://mine.example/";
  expect(await importAhrefsBacklinks(clientId, csv)).toMatchObject({ inserted: 1 });
  db.delete(activityLog).run();
  // Three weeks later.
  const earlier = (column: unknown) => sql`${column} - 1814400`;
  db.update(backlinks)
    .set({ firstSeen: earlier(backlinks.firstSeen), lastSeen: earlier(backlinks.lastSeen) })
    .run();
  Object.assign(reply, { status: 200, html: "nothing here" });
  for (const lost of [0, 1]) {
    await setSetting("lost_link_runner.last_run", 0);
    expect(await runLostLinkCheck()).toEqual({ checked: 1, lost });
  }
  expect(db.select().from(tasks).all()).toEqual([]);
});

it.each([
  ["an imported link that we saw later", { ...neverSeen, lastSeen: new Date(1000) }],
  ["a link we found ourselves", { ...neverSeen, source: "discovered" }],
] as const)("still says so when %s is gone", async (_what, values) => {
  db.update(backlinks).set(values).run();
  Object.assign(reply, { status: 200, html: "nothing here" });
  await runLostLinkCheck();
  expect(db.select().from(tasks).all()).toHaveLength(1);
  // The report prints this date as the day we last saw the link.
  expect(link()).toMatchObject({ status: "lost", lastSeen: values.lastSeen });
  expect(await told()).toEqual({
    report: true,
    advice: true,
    lastSeen: expect.stringContaining(values.lastSeen.toLocaleDateString()),
  });
});

it("takes somebody's word that an imported link is lost", async () => {
  db.update(backlinks).set(neverSeen).run();
  await setBacklinkStatus(link()!.id, "lost");
  expect(await told()).toMatchObject({ report: true, advice: true });
});

it("takes somebody's word that a lost link is back", async () => {
  db.update(backlinks).set({ ...neverSeen, status: "lost", missStreak: 2 }).run();
  await setBacklinkStatus(link()!.id, "active");
  expect(link()).toMatchObject({ status: "active", missStreak: 0 });
  // Seen today, so the next look is two weeks away.
  expect(await runLostLinkCheck()).toEqual({ checked: 0, lost: 0 });
  expect(await told()).toMatchObject({ report: false, advice: false });
  // Gone later is news now: somebody saw it here.
  db.update(backlinks).set({ lastSeen: new Date(1000) }).run();
  Object.assign(reply, { status: 200, html: "nothing here" });
  for (const lost of [0, 1]) {
    await setSetting("lost_link_runner.last_run", 0);
    expect(await runLostLinkCheck()).toEqual({ checked: 1, lost });
  }
  expect(db.select().from(tasks).all()).toHaveLength(1);
});

it("does not take the end of a disavowal for a look at the page", async () => {
  db.update(backlinks).set({ ...neverSeen, status: "disavow" }).run();
  await setBacklinkStatus(link()!.id, "active");
  expect(link()).toMatchObject({ status: "active", lastSeen: new Date(0) });
});

it("uses the whole run for links missed once when nothing else is due", async () => {
  Object.assign(reply, { status: 200, html: '<a href="https://mine.example/">us</a>' });
  for (let i = 0; i < 119; i++) addLink(`https://fine.example/${i}`, { missStreak: i < 10 ? 0 : 1 });
  expect((await runLostLinkCheck()).checked).toBe(100);
  // The ten others were not pushed out.
  expect(db.select().from(backlinks).all().filter((l) => l.missStreak > 0)).toHaveLength(20);
});

it("waits between two pages of one site, and only then", async () => {
  Object.assign(reply, { status: 200, html: '<a href="https://mine.example/">us</a>' });
  addLink("https://blog.example/2", { sourceDomain: "blog.example" });
  for (let i = 0; i < 20; i++) addLink(`https://other${i}.example/`);
  const waits: number[] = [];
  const real = globalThis.setTimeout;
  vi.spyOn(globalThis, "setTimeout").mockImplementation(((run: () => void, ms: number) => {
    if (ms <= 1500) waits.push(ms);
    return real(run, 0);
  }) as typeof setTimeout);
  expect((await runLostLinkCheck()).checked).toBe(22);
  expect(waits).toHaveLength(1);
  expect(waits[0]).toBeGreaterThan(1000);
});

it("leaves the rest for the next run when pages are slow", async () => {
  // The daily agent calls a step failed after five minutes.
  vi.useFakeTimers({ toFake: ["Date"] });
  reply.body = () => {
    vi.setSystemTime(Date.now() + 60_000);
    return new Response('<a href="https://mine.example/">us</a>');
  };
  for (let i = 0; i < 10; i++) addLink(`https://slow.example/${i}`);
  expect((await runLostLinkCheck()).checked).toBe(4);
});

it("shares the time of a run, not only its places", async () => {
  // Pages that answered once and now hang would fill every run.
  vi.useFakeTimers({ toFake: ["Date"] });
  reply.body = () => {
    vi.setSystemTime(Date.now() + 60_000);
    return new Response("nothing here");
  };
  for (let i = 0; i < 10; i++) addLink(`https://missed.example/${i}`, { missStreak: 1 });
  for (let i = 0; i < 10; i++) addLink(`https://new.example/${i}`);
  // Four pages: two of each kind, and the new ones get their first miss.
  expect(await runLostLinkCheck()).toEqual({ checked: 4, lost: 2 });
});

it("counts the pause from the end of a slow answer", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  reply.body = () => {
    vi.setSystemTime(Date.now() + 5_000);
    return new Response('<a href="https://mine.example/">us</a>');
  };
  addLink("https://blog.example/2", { sourceDomain: "blog.example" });
  const waits: number[] = [];
  const real = globalThis.setTimeout;
  vi.spyOn(globalThis, "setTimeout").mockImplementation(((run: () => void, ms: number) => {
    waits.push(ms);
    return real(run, 0);
  }) as typeof setTimeout);
  await runLostLinkCheck();
  expect(waits).toEqual([1500]);
});

describe("when something changes the link while its page loads", () => {
  const here = '<a href="https://mine.example/">us</a>';
  /** Runs the check, and `change` between the request and the answer. */
  const runWith = (html: string, change: () => Promise<void>) => {
    reply.body = () => {
      const changed = change();
      return new Response(
        new ReadableStream({
          start: async (c) => {
            await changed;
            c.enqueue(new TextEncoder().encode(html));
            c.close();
          },
        }),
      );
    };
    return runLostLinkCheck();
  };

  it.each([
    ["disavow", "a second miss", 1, "nothing here"],
    ["lost", "a second miss", 1, "nothing here"],
    ["lost", "a first miss", 0, "nothing here"],
    ["lost", "a find", 1, here],
  ] as const)("keeps a status set by hand: %s, on %s", async (status, _on, missStreak, html) => {
    db.update(backlinks).set({ ...neverSeen, missStreak }).run();
    const { id } = link()!;
    expect(await runWith(html, () => setBacklinkStatus(id, status))).toEqual({ checked: 1, lost: 0 });
    // With a miss of ours on it, a link somebody calls lost would go unreported.
    expect(link()).toMatchObject({ status, missStreak: 0, lastSeen: new Date(0) });
    expect(db.select().from(activityLog).all()).toEqual([]);
  });

  it("does not add a miss from before to one from after the link was found", async () => {
    const now = new Date();
    const refreshIds = [link()!.id];
    const found = () => saveSyncPlan({ toInsert: [], refreshIds, recoverIds: [] }, now);
    expect(await runWith("nothing here", found)).toEqual({ checked: 1, lost: 0 });
    expect(link()).toMatchObject({ status: "active", missStreak: 0 });
  });
});

it("gives up on a page that starts to answer and never ends", async () => {
  const stop = new AbortController();
  const limit = vi.spyOn(AbortSignal, "timeout").mockReturnValue(stop.signal);
  reply.body = (signal) =>
    new Response(
      new ReadableStream({
        start: (c) => signal.addEventListener("abort", () => c.error(signal.reason)),
      }),
    );
  const run = runLostLinkCheck();
  setTimeout(() => stop.abort(), 50);
  expect(await run).toEqual({ checked: 0, lost: 0 });
  expect(limit).toHaveBeenCalledWith(12_000);
}, 5_000);
