/**
 * Bing and Yandex use one key for the whole workspace, which opens every
 * site on that account. So both are only for people who see every client.
 * The YouTube key opens nobody's data, so that tool stays open to the team,
 * and only its key is the owner's.
 * Real accounts and signed cookies; only the request and the two services
 * are made up.
 */

import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import type { ReactElement } from "react";
import { db } from "@/db/client";
import { backlinks, clientMembers, clients, toolRuns, users, workspaceSettings } from "@/db/schema";

const cookies = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "next-action": "x" }),
  cookies: async () => ({
    get: (name: string) => ({ value: cookies.get(name) }),
    set: (name: string, value: string) => cookies.set(name, value),
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<object>()),
  useRouter: () => ({ refresh: () => {} }),
  usePathname: () => "/",
}));

const auth = await import("./auth");
const bing = await import("@/app/tools/bing/actions");
const yandex = await import("@/app/tools/yandex/actions");
const { importBingBacklinksAction } = await import("@/app/backlinks/bing-actions");
const youtube = await import("@/app/tools/youtube/actions");
const runs = await import("@/app/api/tool-runs/actions");
const { getBingApiKey } = await import("./bing-webmaster");
const { getYandexToken, saveYandexToken } = await import("./yandex-webmaster");
const { getYouTubeApiKey } = await import("./youtube-research");
const { setSetting } = await import("./settings-store");
const { EVERY_CLIENT_ONLY } = await import("./workspace-key");

const ROLES = ["owner", "manager", "member", "viewer"] as const;
const people: Record<string, typeof users.$inferSelect> = {};
const SITE = "https://theirs.example/";
const HOST = "https:theirs.example:443";
const TOKEN = "y0_FAKE-token_1234567890";
let mine = 0;
const asked: string[] = [];

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};

const notAll = (outcomes: Record<string, string>, expected: string) =>
  Object.entries(outcomes).filter(([, outcome]) => outcome !== expected);

/** Whatever the refusal looks like: an answer, or the guard's error. */
const outcome = (call: Promise<{ ok: boolean } | null>) =>
  call.then(
    (r) => (r?.ok ? "allowed" : "refused"),
    () => "refused",
  );

const signIn = (who: (typeof ROLES)[number]) => auth.issueSession(people[who]);

beforeAll(async () => {
  vi.stubGlobal("fetch", async (input: string) => {
    const url = String(input);
    asked.push(url);
    if (url.endsWith("/v4/user")) return Response.json({ user_id: 7 });
    if (url.includes("yandex"))
      return Response.json({ hosts: [{ host_id: HOST, unicode_host_url: SITE, verified: true }] });
    if (url.includes("GetUserSites"))
      return Response.json({ d: [{ Url: SITE, IsVerified: true }] });
    if (url.includes("GetLinkCounts"))
      return Response.json({ d: { Links: [{ Url: SITE, Count: 1 }], TotalPages: 1 } });
    if (url.includes("GetUrlLinks"))
      return Response.json({
        d: [{ Url: "https://linker.example/", AnchorText: "a" }],
      });
    return Response.json({ d: null });
  });
  // The address a member may type into their own client.
  mine = db.insert(clients).values({ name: "mine", url: SITE }).returning().get().id;
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

beforeEach(async () => {
  // A developer may have one set, and the app falls back to it.
  vi.stubEnv("YOUTUBE_API_KEY", undefined);
  await setSetting("bing.api_key", "bing-key");
  await setSetting("youtube.api_key", "youtube-key");
  await saveYandexToken(TOKEN);
  db.delete(toolRuns).run();
  db.delete(backlinks).run();
  asked.length = 0;
});

const callEveryAction = async () => ({
  fetchBingSites: await outcome(bing.fetchBingSites()),
  fetchBingInsights: await outcome(bing.fetchBingInsights(null, form({ siteUrl: SITE }))),
  submitBingUrls: await outcome(
    bing.submitBingUrls(null, form({ siteUrl: SITE, urls: `${SITE}a` })),
  ),
  importBingBacklinks: await outcome(importBingBacklinksAction(mine)),
  fetchYandexSites: await outcome(yandex.fetchYandexSites()),
  fetchYandexReport: await outcome(
    yandex.fetchYandexReport(null, form({ hostId: HOST, days: "28" })),
  ),
});

const addRun = (toolId: string, clientId: number | null = null) =>
  db
    .insert(toolRuns)
    .values({ toolId, clientId, label: `run of ${toolId}`, resultJson: { ok: true } })
    .returning()
    .get().id;

const html = (page: unknown) => renderToStaticMarkup(page as ReactElement);
/** A tool's page inside the layout that every tool shares. */
const tool = async (page: ReactElement) =>
  html(await (await import("@/app/tools/layout")).default({ children: page }));
const pages = async () => ({
  bing: await tool(await (await import("@/app/tools/bing/page")).default()),
  yandex: await tool(await (await import("@/app/tools/yandex/page")).default()),
  youtube: await tool(await (await import("@/app/tools/youtube/page")).default()),
  backlinks: html(
    await (await import("@/app/backlinks/c/[clientId]/page")).default({
      params: Promise.resolve({ clientId: String(mine) }),
    }),
  ),
});
const historyText = async (query: { tool?: string } = {}) =>
  html(
    await (await import("@/app/history/page")).default({ searchParams: Promise.resolve(query) }),
  );

/** What someone who sees every client can do, with or without accounts. */
async function worksAsBefore() {
  expect(notAll(await callEveryAction(), "allowed")).toEqual([]);
  expect(db.select().from(backlinks).all()).toHaveLength(1);

  const shown = await pages();
  expect(shown.bing).toContain("Submit URLs");
  expect(shown.yandex).toContain("Loading your sites");
  expect(shown.backlinks).toContain("Import backlinks");
  expect(shown.youtube).toContain('name="query"');
  for (const page of Object.values(shown)) {
    expect(page).not.toContain(EVERY_CLIENT_ONLY);
    expect(page).not.toContain("read-only access");
  }

  // The two runs just made, and both lists of them.
  expect((await runs.fetchRecentRuns({ toolId: "bing" })).length).toBe(1);
  expect((await runs.fetchRecentRuns({ toolId: "yandex" })).length).toBe(1);
  const history = await historyText();
  expect(history).toContain("Bing insights");
  expect(history).toContain(HOST);
}

async function mayChangeTheKeys() {
  const connected = await pages();
  expect(connected.bing).toContain("Disconnect Bing key");
  expect(connected.yandex).toContain("Disconnect Yandex");
  expect(connected.youtube).toContain("Disconnect YouTube key");

  await bing.clearBingKey();
  await yandex.disconnectYandex();
  await youtube.clearYouTubeKey();
  expect(await getYouTubeApiKey()).toBeNull();
  expect(await getBingApiKey()).toBeNull();
  expect(await getYandexToken()).toBeNull();
  const empty = await pages();
  expect(empty.bing).toContain("Save key");
  expect(empty.yandex).toContain("Connect Yandex Webmaster");
  expect(empty.youtube).toContain("Save key");

  await bing.saveBingKey(form({ key: "another" }));
  await yandex.connectYandex(null, form({ token: TOKEN }));
  await youtube.saveYouTubeKey(form({ key: "another" }));
  expect(await getYouTubeApiKey()).toBe("another");
  expect(await getBingApiKey()).toBe("another");
  expect(await getYandexToken()).toBe(TOKEN);
}

// Before the first account is made: this has to stay the first block.
describe("an install without accounts", () => {
  it("works as before, keys included", async () => {
    expect(auth.accountsEnabled()).toBe(false);
    await worksAsBefore();
    await mayChangeTheKeys();
  });
});

describe("with accounts", () => {
  beforeAll(async () => {
    for (const role of ROLES) {
      const made = await auth.registerUser({
        email: `${role}@example.com`,
        password: "a long enough passphrase",
        role,
        allowWhenAccountsExist: true,
      });
      if (!made.ok) throw new Error(made.error);
      people[role] = made.user;
    }
    for (const role of ["member", "viewer"])
      db.insert(clientMembers).values({ userId: people[role].id, clientId: mine }).run();
  });

  it.each(["owner", "manager"] as const)("works as before for the %s", async (who) => {
    await signIn(who);
    await worksAsBefore();
  });

  it("lets the owner change the keys", async () => {
    await signIn("owner");
    await mayChangeTheKeys();
  });

  it("offers no button to remove a YouTube key that comes from the environment", async () => {
    await signIn("owner");
    await youtube.clearYouTubeKey();
    vi.stubEnv("YOUTUBE_API_KEY", "env-key");
    const { youtube: page } = await pages();
    expect(page).not.toContain("Save key");
    expect(page).not.toContain("Disconnect");
  });

  it.each(["manager", "member", "viewer"] as const)(
    "does not let the %s change a key, nor offers it",
    async (who) => {
      await signIn(who);
      await expect(bing.saveBingKey(form({ key: "another" }))).rejects.toThrow("owner");
      await expect(bing.clearBingKey()).rejects.toThrow("owner");
      await expect(yandex.disconnectYandex()).rejects.toThrow("owner");
      await expect(youtube.saveYouTubeKey(form({ key: "another" }))).rejects.toThrow("owner");
      await expect(youtube.clearYouTubeKey()).rejects.toThrow("owner");
      expect(await getYouTubeApiKey()).toBe("youtube-key");
      expect(await getBingApiKey()).toBe("bing-key");

      const connected = await pages();
      expect(connected.bing).not.toContain("Disconnect");
      expect(connected.yandex).not.toContain("Disconnect");
      expect(connected.youtube).not.toContain("Disconnect");
      // A viewer only looks, and the search refuses them.
      const readOnly = who === "viewer";
      expect(connected.youtube.includes("<form")).toBe(!readOnly);
      for (const page of [connected.bing, connected.yandex, connected.youtube])
        expect(page.split("read-only access")).toHaveLength(readOnly ? 2 : 1);
      const search = youtube.researchOnYouTube(null, form({ query: "cooking" }));
      expect(await search.then(() => "asked", (e: Error) => e.message)).toMatch(
        readOnly ? "You have read-only access" : "asked",
      );
      db.delete(workspaceSettings).where(eq(workspaceSettings.key, "bing.api_key")).run();
      db.delete(workspaceSettings).where(eq(workspaceSettings.key, "youtube.api_key")).run();
      await saveYandexToken(null);
      const empty = await pages();
      expect(empty.bing).not.toContain("<form");
      expect(empty.yandex).not.toContain("<form");
      expect(empty.youtube).not.toContain("<form");
      expect(empty.youtube).toContain("Only the workspace owner can add its key");
      const why = who === "manager" ? "workspace owner" : EVERY_CLIENT_ONLY;
      expect(empty.bing).toContain(why);
      expect(empty.yandex).toContain(why);
    },
  );

  it.each(["member", "viewer", "revoked"] as const)(
    "refuses %s before anything is asked of Bing or Yandex",
    async (who) => {
      await signIn(who === "revoked" ? "member" : who);
      if (who === "revoked")
        db.update(users).set({ active: false }).where(eq(users.id, people.member.id)).run();
      const outcomes = await callEveryAction();
      db.update(users).set({ active: true }).where(eq(users.id, people.member.id)).run();
      expect(notAll(outcomes, "refused")).toEqual([]);
      expect(asked).toEqual([]);
      expect(db.select().from(backlinks).all()).toEqual([]);
      expect(db.select().from(toolRuns).all()).toEqual([]);
    },
  );

  it.each(["member", "viewer"] as const)("tells the %s why instead", async (who) => {
    await signIn(who);
    const shown = await pages();
    for (const page of [shown.bing, shown.yandex, shown.backlinks])
      expect(page).toContain(EVERY_CLIENT_ONLY);
    expect(shown.youtube).not.toContain(EVERY_CLIENT_ONLY);
    expect(shown.bing).not.toContain("Submit URLs");
    expect(shown.yandex).not.toContain("Loading your sites");
    expect(shown.backlinks).not.toContain("Import backlinks");
    expect(await bing.fetchBingSites()).toMatchObject({
      ok: false,
      error: expect.stringContaining(EVERY_CLIENT_ONLY),
    });
  });

  it.each(["member", "viewer"] as const)(
    "keeps old Bing and Yandex runs from the %s, and no others",
    async (who) => {
      // Also one filed under their own client: the site is not the client's.
      for (const clientId of [null, mine]) for (const id of ["bing", "yandex"]) addRun(id, clientId);
      addRun("robots");
      addRun("headers", mine);

      await signIn(who);
      for (const toolId of ["bing", "yandex"]) {
        expect(await runs.fetchRecentRuns({ toolId })).toEqual([]);
        expect(await runs.fetchRecentRuns({ toolId, clientId: mine })).toEqual([]);
        expect(await historyText({ tool: toolId })).not.toContain(`run of ${toolId}`);
      }
      const history = await historyText();
      expect(history).toContain("run of robots");
      expect(history).toContain("run of headers");
      expect(history).toContain("2 of 2 total runs");
      expect(history).not.toMatch(/run of (bing|yandex)/);
      expect(await runs.fetchRecentRuns({ toolId: "robots" })).toHaveLength(1);

      const { MostUsedTools } = await import("@/app/tools/most-used");
      const rail = html(await MostUsedTools());
      expect(rail).toContain("run of robots");
      expect(rail).not.toMatch(/run of (bing|yandex)/);

      await signIn("owner");
      expect(await historyText()).toContain("6 of 6 total runs");
    },
  );

  it("does not let a member delete or pin a run they cannot see", async () => {
    const hidden = addRun("bing");
    const shared = addRun("robots");
    const row = (id: number) => db.select().from(toolRuns).where(eq(toolRuns.id, id)).get();

    await signIn("member");
    for (const id of [hidden, shared]) await runs.togglePinAction(id, "x");
    expect(row(hidden)?.pinned).toBe(false);
    expect(row(shared)?.pinned).toBe(true);
    for (const id of [hidden, shared]) await runs.deleteRunAction(id, "x");
    expect(await runs.clearAllRunsForTool("bing")).toBe(0);
    expect(row(hidden)).toBeDefined();
    expect(row(shared)).toBeUndefined();

    await signIn("owner");
    await runs.togglePinAction(hidden, "bing");
    expect(row(hidden)?.pinned).toBe(true);
    await runs.deleteRunAction(hidden, "bing");
    expect(row(hidden)).toBeUndefined();
  });
});
