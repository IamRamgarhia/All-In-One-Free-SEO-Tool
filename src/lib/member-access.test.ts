/**
 * What a team member, and someone whose session was revoked, can reach.
 * Real accounts and signed cookies; only the request itself is made up.
 */

import { inspect } from "node:util";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import {
  agentActions,
  audits,
  automations,
  clientMembers,
  clients,
  monitoredPages,
  proposals,
  reportArchives,
  reportBatches,
  users,
} from "@/db/schema";

const request = vi.hoisted(() => ({
  open: true,
  action: true,
  cookies: new Map<string, string>(),
}));
vi.mock("next/headers", () => {
  const inside = <T>(value: T) => {
    if (!request.open) throw new Error("outside a request scope");
    return value;
  };
  return {
    headers: async () => inside(new Headers(request.action ? { "next-action": "x" } : {})),
    cookies: async () =>
      inside({
        get: (name: string) => ({ value: request.cookies.get(name) }),
        set: (name: string, value: string) => request.cookies.set(name, value),
      }),
  };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<object>()),
  notFound: () => {
    throw new Error("not found");
  },
}));
const fetched = vi.hoisted(() => [] as string[]);
vi.mock("./page-monitor", () => ({
  fetchSnapshot: async (url: string) => {
    fetched.push(url);
    return { ok: false, error: "no network in tests" };
  },
}));

const nudged = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("./scheduler", () => ({ startScheduler: () => {}, tickScheduler: nudged }));

const auth = await import("./auth");
const { getSetting, setSetting } = await import("./settings-store");
const people: Record<string, typeof users.$inferSelect> = {};
let mine = 0;
let theirs = 0;

beforeAll(async () => {
  // Before the first account, no user means the one person who uses it.
  expect(await auth.canSeeClient(null, 1)).toBe(true);
  expect(await auth.visibleClientIds(null)).toBeNull();
  for (const role of ["owner", "member"] as const) {
    const made = await auth.registerUser({
      email: `${role}@example.com`,
      password: "a long enough passphrase",
      role,
      allowWhenAccountsExist: true,
    });
    if (!made.ok) throw new Error(made.error);
    people[role] = made.user;
  }
  const add = (name: string) =>
    db.insert(clients).values({ name, url: `https://${name}.example` }).returning().get().id;
  mine = add("mine");
  theirs = add("theirs");
  db.insert(clientMembers).values({ userId: people.member.id, clientId: mine }).run();
});

beforeEach(async () => {
  request.open = true;
  request.action = true;
  await auth.issueSession(people.member);
});

const text = (page: unknown) => inspect(page, { depth: 30, maxStringLength: Infinity });
const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};

describe("a revoked session", () => {
  it("sees no client and no settings", async () => {
    expect(await auth.canSeeClient(await auth.currentUser(), mine)).toBe(true);
    db.update(users).set({ active: false }).where(eq(users.id, people.member.id)).run();
    const nobody = await auth.currentUser();
    db.update(users).set({ active: true }).where(eq(users.id, people.member.id)).run();

    expect(nobody).toBeNull();
    expect(await auth.canSeeClient(nobody, mine)).toBe(false);
    expect(await auth.visibleClientIds(nobody)).toEqual([]);
    request.cookies.clear();
    expect(await auth.maySeeSettings()).toBe(false);
    expect(await auth.mayEdit()).toBe(false);

    // What the whole team shares has no client to check.
    const noQuery = { searchParams: Promise.resolve({}) };
    for (const { default: Page } of [
      await import("@/app/leads/page"),
      await import("@/app/news/page"),
      await import("@/app/proposals/page"),
      await import("@/app/link-building/page"),
      await import("@/app/clients/import/page"),
      await import("@/app/clients/new/page"),
      await import("@/app/tools/branded-split/page"),
      await import("@/app/tools/cannibalization/page"),
      await import("@/app/tools/gsc-coverage/page"),
      await import("@/app/tools/traffic-drop/page"),
      await import("@/app/tools/indexnow/page"),
      await import("@/app/welcome/page"),
    ])
      await expect(Page(noQuery), Page.name).rejects.toThrow("not found");
  });
});

it("is sent back to sign in by the proxy, whatever the page", async () => {
  const { proxy } = await import("@/proxy");
  const { NextRequest } = await import("next/server");
  const { SESSION_COOKIE } = await import("./session-token");
  const visit = async (accept: string) =>
    proxy(
      new NextRequest("http://localhost/tools", {
        headers: { accept, cookie: `${SESSION_COOKIE}=${request.cookies.get(SESSION_COOKIE)}` },
      }),
    );
  const active = (value: boolean) =>
    db.update(users).set({ active: value }).where(eq(users.id, people.member.id)).run();

  expect((await visit("text/html")).headers.get("x-middleware-next")).toBe("1");
  active(false);
  const page = await visit("text/html");
  const download = await visit("text/csv");
  active(true);
  expect(page.headers.get("location")).toBe("http://localhost/login?next=%2Ftools");
  expect(download.status).toBe(401);
});

describe("a member", () => {
  it("does not see settings, and the owner does", async () => {
    expect(await auth.maySeeSettings()).toBe(false);
    await auth.issueSession(people.owner);
    expect(await auth.maySeeSettings()).toBe(true);
  });

  it("opens no client by an address that only starts with its number", async () => {
    const { default: PlanPage } = await import("@/app/clients/[id]/plan/page");
    const open = (id: string) => PlanPage({ params: Promise.resolve({ id }) });
    await expect(open(String(mine))).resolves.toBeTruthy();
    for (const id of [`${theirs}`, `${theirs}abc`, `${theirs}.5`, ` ${theirs}`, "", "abc"])
      await expect(open(id), id).rejects.toThrow("not found");
  });

  it("cannot compare their audit with another client's", async () => {
    const { default: DiffPage } = await import("@/app/audits/diff/page");
    const audit = (clientId: number) =>
      String(db.insert(audits).values({ clientId }).returning().get().id);
    const open = (a: string, b: string) => DiffPage({ searchParams: Promise.resolve({ a, b }) });
    const [first, second, other] = [audit(mine), audit(mine), audit(theirs)];
    await expect(open(first, second)).resolves.toBeTruthy();
    await expect(open(first, other)).rejects.toThrow("not found");
    await expect(open(other, first)).rejects.toThrow("not found");
  });

  it("cannot make, switch or delete an automation that runs on every client", async () => {
    const actions = await import("@/app/automations/actions");
    const input = { name: "all", trigger: "page_change", actionKind: "log", logMessage: "m" };
    expect(await actions.createAutomation(null, form(input))).toMatchObject({ ok: false });
    expect(
      await actions.createAutomation(null, form({ ...input, clientId: String(mine) })),
    ).toMatchObject({ ok: true });

    await auth.issueSession(people.owner);
    const made = await actions.createAutomation(null, form(input));
    if (!made.ok) throw new Error(made.error);
    await auth.issueSession(people.member);
    await actions.setAutomationEnabled(made.id, false);
    await actions.deleteAutomation(made.id);
    expect(
      db.select().from(automations).where(eq(automations.id, made.id)).get(),
    ).toMatchObject({ enabled: true });
  });

  it("cannot set where the weekly email about every client goes", async () => {
    const { loadDigestSettings, setSchedule } = await import("@/app/digest/actions");
    const input = form({ enabled: "on", email: "me@example.com" });
    expect(await setSchedule(null, input)).toMatchObject({ ok: false });
    expect(await getSetting("digest.recipient_email")).toBeNull();
    await auth.issueSession(people.owner);
    expect(await setSchedule(null, input)).toMatchObject({ ok: true });
    expect(await loadDigestSettings()).toMatchObject({ recipientEmail: "me@example.com" });
    await auth.issueSession(people.member);
    expect(await loadDigestSettings()).toMatchObject({ recipientEmail: "" });
  });

  it("follows a batch of reports only when all of it is about their clients", async () => {
    const { pollBatch } = await import("@/app/reports/batch/actions");
    const batch = (currentClientId: number | null, done: number[]) => {
      const { id } = db
        .insert(reportBatches)
        .values({ startedAt: new Date(), currentClientId })
        .returning()
        .get();
      for (const clientId of done)
        db.insert(reportArchives).values({ clientId, title: "r", batchId: id }).run();
      return id;
    };
    expect(await pollBatch(batch(mine, [mine]))).not.toBeNull();
    expect(await pollBatch(batch(theirs, [mine]))).toBeNull();
    const mixed = batch(null, [mine, theirs]);
    expect(await pollBatch(mixed)).toBeNull();
    await auth.issueSession(people.owner);
    expect(await pollBatch(mixed)).not.toBeNull();
  });

  it("reads nothing of other clients, and no webhook address, on shared pages", async () => {
    await setSetting("webhook.url", "https://hooks.example/secret");
    await setSetting("install_health.last", {
      at: new Date().toISOString(),
      issues: [mine, theirs].map((clientId) => ({
        id: `i${clientId}`, severity: "broken", title: `issue of ${clientId}`,
        evidence: "e", fixHref: "/", fixLabel: "f", clientId,
      })),
    });
    const { default: DigestPage } = await import("@/app/digest/page");
    const { default: AutomationsPage } = await import("@/app/automations/page");
    const { InstallHealthBanner } = await import("@/app/install-health-banner");
    const { AgencyWeekInReview } = await import("@/app/agency-week");
    const see = async () => ({
      digest: text(await DigestPage()),
      automations: text(await AutomationsPage()),
      banner: text(await InstallHealthBanner()),
      week: await AgencyWeekInReview(),
    });

    const member = await see();
    expect(member.digest).toContain("https://mine.example");
    expect(member.digest).not.toContain("https://theirs.example");
    expect(member.automations).not.toContain("hooks.example");
    expect(member.banner).toContain(`issue of ${mine}`);
    expect(member.banner).not.toContain(`issue of ${theirs}`);
    expect(member.week).toBeNull();

    await auth.issueSession(people.owner);
    const owner = await see();
    expect(owner.digest).toContain("https://theirs.example");
    expect(owner.automations).toContain("hooks.example");
    expect(owner.banner).toContain(`issue of ${theirs}`);
    expect(owner.week).not.toBeNull();
  });

  it("cannot move a proposal to another client", async () => {
    const { updateProposal } = await import("@/app/proposals/actions");
    const { id } = db
      .insert(proposals)
      .values({ clientId: mine, title: "before", prospectName: "p" })
      .returning()
      .get();
    const patch = { title: "after", clientId: theirs };
    expect(await updateProposal(id, patch)).toEqual({ ok: true });
    expect(db.select().from(proposals).where(eq(proposals.id, id)).get()).toMatchObject({
      title: "after",
      clientId: mine,
    });
  });

  it("is offered the trial only on their own clients' changes", async () => {
    const { trialOfferAction } = await import("@/app/agent/autopilot/actions");
    const { trialCandidates } = await import("./agent/trial");
    const { rowScope } = await import("./client-scope");
    for (const clientId of [mine, theirs, theirs])
      db.insert(agentActions).values({ clientId, kind: "k", risk: "safe", status: "queued" }).run();
    expect(await trialOfferAction()).toMatchObject({ waiting: 1 });
    const scope = await rowScope(agentActions.clientId);
    expect((await trialCandidates(3, undefined, scope)).map((c) => c.clientId)).toEqual([mine]);
    await auth.issueSession(people.owner);
    expect(await trialOfferAction()).toMatchObject({ waiting: 3 });
  });
});

it("still checks every client's pages in the background, where nobody is signed in", async () => {
  for (const clientId of [mine, theirs])
    db.insert(monitoredPages).values({ clientId, url: `https://${clientId}.example/` }).run();
  const urls = [mine, theirs].map((id) => `https://${id}.example/`);

  const { checkAllMonitoredPages } = await import("@/app/monitor/actions");
  await checkAllMonitoredPages();
  expect(fetched.splice(0)).toEqual(urls.slice(0, 1));

  request.open = false;
  const { tickPageMonitorRunner } = await import("./report-mailer");
  await tickPageMonitorRunner();
  expect(fetched).toEqual(urls);
});

it("starts the background jobs from a visit, never from someone's action", async () => {
  // Started while answering an action, they would run as that person.
  const { default: DashboardPage } = await import("@/app/page");
  await DashboardPage();
  expect(nudged).not.toHaveBeenCalled();
  request.action = false;
  await DashboardPage();
  expect(nudged).toHaveBeenCalledOnce();
});
