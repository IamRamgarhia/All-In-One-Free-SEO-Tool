/**
 * The workspace's Google account reaches every client. Real accounts and
 * signed cookies; Google itself is made up.
 */

import { inspect } from "node:util";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { clientMembers, clients, toolFindings, toolRuns, users } from "@/db/schema";

const request = vi.hoisted(() => ({ open: true, referer: "", cookies: new Map<string, string>() }));
vi.mock("next/headers", () => {
  const inside = <T>(value: T) => {
    if (!request.open) throw new Error("outside a request scope");
    return value;
  };
  return {
    headers: async () => inside(new Headers({ "next-action": "x", referer: request.referer })),
    cookies: async () =>
      inside({
        get: (name: string) => ({ value: request.cookies.get(name) }),
        set: (name: string, value: string) => request.cookies.set(name, value),
      }),
  };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const loc = (name: string) => `accounts/1/locations/${name}`;
/** What each Google account reaches: the shared one, and client 3's own. */
const reach = vi.hoisted(() => ({ ownClient: 0, website: null as string | null }));
const of = (scope?: number) =>
  scope === reach.ownClient ? ["own", "ownSecond"] : ["theirs", "mine", "unlinked"];
const asked = vi.hoisted(() => [] as string[]);
vi.mock("./google-oauth", async (original) => ({
  ...(await original<object>()),
  getAccessToken: async () => "token",
  inspectGscUrl: async (o: { siteUrl: string }) => {
    asked.push(o.siteUrl);
    throw new Error("no Google in tests");
  },
  listGscProperties: async (scope?: number) =>
    of(scope).map((n) => ({ siteUrl: n, permissionLevel: "siteOwner" })),
  listGa4Properties: async (scope?: number) =>
    of(scope).map((n) => ({ id: n, displayName: n, accountName: "a" })),
  fetchGscPerformance: async (o: { siteUrl: string }) => {
    asked.push(o.siteUrl);
    return [];
  },
}));
vi.mock("./gbp-api", async (original) => ({
  ...(await original<object>()),
  listGbpAccounts: async () => [{ name: "accounts/1", accountName: "a" }],
  listGbpLocations: async (o: { clientIdScope?: number }) =>
    of(o.clientIdScope).map((n) => ({
      name: loc(n),
      title: n,
      websiteUri: n === "unlinked" ? reach.website : null,
    })),
  listGbpReviews: async (o: { locationName: string }) => {
    asked.push(o.locationName);
    return [];
  },
  fetchGbpLocationSummary: async (o: { locationName: string }) => {
    asked.push(o.locationName);
    return null;
  },
}));

vi.mock("./traffic-drop", async (original) => ({
  ...(await original<object>()),
  diagnoseTrafficDrop: async (o: { siteUrl: string }) => {
    asked.push(o.siteUrl);
    return { ok: false, error: "no Google in tests" };
  },
}));
/** Review replies go through the real code, up to the request. */
vi.stubGlobal("fetch", async (url: string) => {
  asked.push(new URL(url).pathname);
  return new Response("{}");
});

const auth = await import("./auth");
const { getSetting, setSetting } = await import("./settings-store");
const people: Record<string, typeof users.$inferSelect> = {};
const ids: Record<string, number> = {};
const saved = (id: number) => db.select().from(clients).where(eq(clients.id, id)).get()!;
const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};

beforeAll(async () => {
  for (const role of ["owner", "member", "manager"] as const) {
    const made = await auth.registerUser({
      email: `${role}@example.com`,
      password: "a long enough passphrase",
      role,
      allowWhenAccountsExist: true,
    });
    if (!made.ok) throw new Error(made.error);
    people[role] = made.user;
  }
  for (const name of ["mine", "theirs", "own"]) {
    const linked = name === "own" ? null : name;
    ids[name] = db
      .insert(clients)
      .values({
        name,
        url: `https://${name}.example`,
        gbpUrl: "https://maps.example",
        gscProperty: linked,
        ga4PropertyId: linked,
        gbpLocationName: linked && loc(linked),
        googleRefreshToken: linked ? null : "token",
      })
      .returning()
      .get().id;
  }
  reach.ownClient = ids.own;
  for (const name of ["mine", "own"])
    db.insert(clientMembers).values({ userId: people.member.id, clientId: ids[name] }).run();
});
beforeEach(async () => {
  request.open = true;
  asked.length = 0;
  await auth.issueSession(people.member);
});

/** Every action that is sent a property, listing or review. */
const sent: [string, (name: string) => Promise<{ ok: boolean } | null>][] = [
  ["cannibalization", async (site) => (await import("@/app/tools/cannibalization/actions")).runCannibalScan(null, form({ site }))],
  ["branded split", async (site) => (await import("@/app/tools/branded-split/actions")).runSplit(null, form({ site, brandTerms: "b" }))],
  ["coverage", async (site) => (await import("@/app/tools/gsc-coverage/actions")).runCoverage(null, form({ site, urls: "https://a.example/" }))],
  ["traffic drop", async (siteUrl) => (await import("@/app/tools/traffic-drop/actions")).runDiagnostic(null, form({ siteUrl }))],
  ["read reviews", async (n) => (await import("@/app/tools/gbp-reply/actions")).fetchReviewsWithDrafts(loc(n), "b")],
  ["send a reply", async (n) => (await import("@/app/tools/gbp-reply/actions")).submitReply(null, form({ reviewName: `${loc(n)}/reviews/9`, comment: "Thank you!" }))],
  ["client reply", async (n) => (await import("@/app/gbp/actions")).postGbpReply({ clientId: ids.mine, reviewName: `${loc(n)}/reviews/9`, comment: "Thank you!" })],
  ["check a listing", async (n) => (await import("@/app/gbp/actions")).pingGbpLocation({ clientId: ids.mine, locationName: loc(n) })],
  ["client reviews", async (n) => (await import("@/app/gbp/actions")).loadGbpForClient(ids.mine, loc(n))],
];

describe.each(sent)("%s", (_name, run) => {
  const reaches = async (name: string) => {
    asked.length = 0;
    await run(name);
    return asked.some((a) => a.includes(name));
  };

  it("uses for a member only what is linked to their clients", async () => {
    expect(await reaches("theirs")).toBe(false);
    expect(await reaches("unlinked")).toBe(false);
    expect(await reaches("mine")).toBe(true);
  });

  it("uses anything for those who see every client", async () => {
    for (const role of ["manager", "owner"]) {
      await auth.issueSession(people[role]);
      expect(await reaches("theirs"), role).toBe(true);
      expect(await reaches("unlinked"), role).toBe(true);
    }
  });
});

it("sends no reply to a review named with a way out of the listing", async () => {
  const { submitReply } = await import("@/app/tools/gbp-reply/actions");
  const { postGbpReply } = await import("@/app/gbp/actions");
  const comment = "Thank you!";
  for (const way of ["../../theirs/reviews/9", "..\\..\\theirs\\reviews\\9", "%2e%2e/9", "9?x=", "9#", ""]) {
    const reviewName = `${loc("mine")}/reviews/${way}`;
    expect(await submitReply(null, form({ reviewName, comment })), way).toMatchObject({ ok: false });
    expect(await postGbpReply({ clientId: ids.mine, reviewName, comment }), way).toMatchObject({ ok: false });
  }
  expect(asked).toEqual([]);
});

it("lists on the tools pages only what the person may use", async () => {
  const pages = [
    await import("@/app/tools/cannibalization/page"),
    await import("@/app/tools/branded-split/page"),
    await import("@/app/tools/gsc-coverage/page"),
    await import("@/app/tools/traffic-drop/page"),
    await import("@/app/tools/gbp-reply/page"),
  ];
  const shown = async () =>
    Promise.all(pages.map(async (p) => inspect(await p.default(), { depth: 30 })));
  for (const page of await shown()) {
    expect(page).toMatch(/\bmine\b/);
    expect(page).not.toMatch(/\b(theirs|unlinked)\b/);
  }
  await auth.issueSession(people.owner);
  for (const page of await shown()) expect(page).toMatch(/\btheirs\b/);
});

it("still runs in the background, and files a run under the property's client", async () => {
  const { runCannibalScan } = await import("@/app/tools/cannibalization/actions");
  db.delete(toolRuns).run();
  await auth.issueSession(people.owner);
  await runCannibalScan(null, form({ site: "theirs" }));
  request.open = false;
  await runCannibalScan(null, form({ site: "mine" }));
  expect(db.select().from(toolRuns).all().map((r) => r.clientId)).toEqual([ids.theirs, ids.mine]);
});

it("does not leave a run where people without that property would see it", async () => {
  const { runCannibalScan } = await import("@/app/tools/cannibalization/actions");
  const savedFor = async (site: string) => {
    db.delete(toolRuns).run();
    await runCannibalScan(null, form({ site }));
    return db.select().from(toolRuns).all().map((r) => r.clientId);
  };
  await auth.issueSession(people.owner);
  request.referer = `http://localhost/tools?clientId=${ids.mine}`;
  expect(await savedFor("theirs")).toEqual([ids.theirs]);
  expect(await savedFor("unlinked")).toEqual([]);
  request.referer = "";
  // Two clients on one property: one of them, never everybody.
  db.update(clients).set({ gscProperty: "theirs" }).where(eq(clients.id, ids.own)).run();
  expect([ids.theirs, ids.own]).toContain((await savedFor("theirs"))[0]);
  db.update(clients).set({ gscProperty: null }).where(eq(clients.id, ids.own)).run();
});

it("tells a member with nothing linked what to ask for", async () => {
  db.update(clients).set({ gscProperty: null, gbpLocationName: null }).where(eq(clients.id, ids.mine)).run();
  for (const page of [
    await import("@/app/tools/cannibalization/page"),
    await import("@/app/tools/branded-split/page"),
    await import("@/app/tools/gsc-coverage/page"),
    await import("@/app/tools/traffic-drop/page"),
    await import("@/app/tools/gbp-reply/page"),
  ])
    expect(inspect(await page.default(), { depth: 30 })).toContain("NothingLinked");
  db.update(clients).set({ gscProperty: "mine", gbpLocationName: loc("mine") }).where(eq(clients.id, ids.mine)).run();
});

it("keeps a schedule's listing that somebody else set, and accepts no other", async () => {
  const { createSchedule, updateSchedule } = await import("@/app/clients/[id]/automations/actions");
  const fields = (name: string, more = {}) =>
    form({
      clientId: String(ids.mine), kind: "gbp_post", cadenceDays: "7", timeUtc: "900",
      destination: "gbp", gbpLocationName: loc(name), ...more,
    });
  expect(await createSchedule(null, fields("theirs"))).toMatchObject({ ok: false });
  await auth.issueSession(people.owner);
  const made = await createSchedule(null, fields("unlinked"));
  if (!made?.ok) throw new Error(made?.error);
  await auth.issueSession(people.member);
  const scheduleId = String(made.id);
  expect(await updateSchedule(null, fields("unlinked", { scheduleId }))).toMatchObject({ ok: true });
  expect(await updateSchedule(null, fields("theirs", { scheduleId }))).toMatchObject({ ok: false });
});

it("does not let a member reach another property by linking it to their client", async () => {
  const google = await import("@/app/clients/[id]/google-actions");
  const { chooseLocation } = await import("@/app/gbp/c/[clientId]/reviews/actions");
  const link = (clientId: number, gscProperty: string | null, ga4PropertyId: string | null) =>
    google.saveGoogleProperties({ clientId, gscProperty, ga4PropertyId });

  expect(await link(ids.mine, "theirs", "mine")).toMatchObject({ ok: false });
  expect(await link(ids.mine, "mine", "theirs")).toMatchObject({ ok: false });
  expect(await chooseLocation(ids.mine, loc("theirs"))).toMatchObject({ ok: false });
  expect(saved(ids.mine)).toMatchObject({ gscProperty: "mine", gbpLocationName: loc("mine") });
  expect(await link(ids.mine, "mine", null)).toEqual({ ok: true });

  const offered = await google.fetchGoogleProperties();
  expect(offered).toMatchObject({ gsc: [{ siteUrl: "mine" }], ga4: [] });
  const { loadGbpForClient } = await import("@/app/gbp/actions");
  expect(await loadGbpForClient(ids.mine)).toMatchObject({
    accounts: [],
    locations: [{ title: "mine" }],
  });

  // The client's own Google account holds only listings that it reaches.
  const { listLocationChoices } = await import("@/app/gbp/c/[clientId]/reviews/actions");
  expect(await listLocationChoices(ids.mine)).toMatchObject({ locations: [{ title: "mine" }], hidden: 2 });
  expect(await listLocationChoices(ids.own)).toMatchObject({ locations: [{ title: "own" }, { title: "ownSecond" }], hidden: 0 });
  expect(await chooseLocation(ids.own, loc("theirs"))).toMatchObject({ ok: false });
  const issue = (clientId: number) => ({ id: `gbp_listing_${clientId}` });
  await setSetting("install_health.last", { at: "x", issues: [issue(ids.own), issue(ids.mine)] });
  expect(await chooseLocation(ids.own, loc("own"))).toMatchObject({ ok: true });
  expect(await getSetting("install_health.last")).toMatchObject({ issues: [issue(ids.mine)] });

  await auth.issueSession(people.owner);
  expect(await link(ids.mine, "unlinked", null)).toEqual({ ok: true });
});

it("lets only those who see every client import sites from Google", async () => {
  const { importSelectedProperties, listImportableProperties } = await import(
    "@/app/clients/import/actions"
  );
  expect(await listImportableProperties()).toMatchObject({ ok: false });
  expect(await importSelectedProperties({ keys: ["gsc:theirs"] })).toMatchObject({ imported: 0 });
  await auth.issueSession(people.owner);
  expect(await listImportableProperties()).toMatchObject({ ok: true, gscCount: 3 });
});

it("does not guess a listing by website when there are accounts", async () => {
  // A member can change the website.
  request.open = false;
  const { tickGbpMonitor } = await import("./gbp-monitor");
  reach.website = "https://guess.example";
  const id = db
    .insert(clients)
    .values({ name: "guess", url: "https://guess.example", gbpUrl: "https://maps.example" })
    .returning()
    .get().id;
  const outcome = (await tickGbpMonitor()).find((o) => o.clientId === id);
  db.delete(clients).where(eq(clients.id, id)).run();
  reach.website = null;
  expect(outcome).toMatchObject({ ok: false, needsListing: true });
});

it("files reviews under the client whose listing they are on", async () => {
  request.open = false;
  const { tickGbpMonitor } = await import("./gbp-monitor");
  const none = db
    .insert(clients)
    .values({ name: "none", url: "https://n.example", gbpUrl: "https://maps.example" })
    .returning()
    .get().id;
  db.update(clients).set({ gbpLocationName: null }).where(eq(clients.id, ids.own)).run();
  db.delete(toolFindings).run();
  db.delete(toolRuns).run();
  const outcomes = await tickGbpMonitor();
  const filed = db.select().from(toolRuns).all();
  expect(Object.fromEntries(filed.map((r) => [r.clientId, r.inputJson]))).toEqual({
    [ids.mine]: { locationName: loc("mine") },
    [ids.theirs]: { locationName: loc("theirs") },
    [ids.own]: { locationName: loc("own") },
  });
  expect(outcomes.find((o) => o.clientId === none)).toMatchObject({ ok: false, needsListing: true });
});
