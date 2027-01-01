import { NextRequest } from "next/server";
import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { clientMembers, clients, users, type User } from "@/db/schema";
import { getSetting } from "@/lib/settings-store";

const session = vi.hoisted(() => ({ user: null as User | null }));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<object>()),
  currentUser: async () => session.user,
  currentUserId: async () => session.user?.id ?? null,
}));
const { GET: auth } = await import("./auth/route");
const { GET: callback } = await import("./callback/route");
const { signInState } = await import("@/lib/google-sign-in-state");

const exchange = vi.fn(async (..._args: unknown[]) =>
  Response.json({ access_token: "a", refresh_token: "r", expires_in: 3600 }),
);
vi.stubGlobal("fetch", exchange);

const start = (query: string) => auth(new NextRequest(`http://localhost/api/google/auth?${query}`));
const comeBack = (state: string) =>
  callback(
    new NextRequest(
      `http://localhost/api/google/callback?code=c&state=${encodeURIComponent(state)}`,
    ),
  );

/** The state Google would send back after this start. */
const stateOf = (res: Response) =>
  new URL(res.headers.get("location")!).searchParams.get("state")!;

let mine = 0;
let theirs = 0;
const tokenOf = (id: number) =>
  db.select().from(clients).where(eq(clients.id, id)).get()!.googleRefreshToken;

beforeAll(() => {
  process.env.GOOGLE_OAUTH_CLIENT_ID = "id";
  process.env.GOOGLE_OAUTH_CLIENT_SECRET = "secret";
  const add = (name: string) =>
    db.insert(clients).values({ name, url: "https://a.example" }).returning().get().id;
  mine = add("mine");
  theirs = add("theirs");
});
beforeEach(() => exchange.mockClear());

it("lets an install without accounts connect, as before", async () => {
  const started = await start("");
  expect(started.headers.get("location")).toContain("accounts.google.com");
  expect((await comeBack(stateOf(started))).headers.get("location")).toBe("/settings/google?connected=1");
  expect(await getSetting("google.refresh_token")).toBeTruthy();
});

it("refuses an answer to a sign-in that nobody started here", async () => {
  const state = stateOf(await start(`clientId=${mine}`));
  const changed = state.replace(`|${mine}|`, `|${theirs}|`);
  expect(changed).not.toBe(state);
  for (const bad of ["", "popup", `clientId:${mine}`, changed, state.slice(0, -1), `${state}x`]) {
    const res = await comeBack(bad);
    expect(await res.text(), bad).toContain("not started here");
  }
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 61 * 60_000 });
  expect((await comeBack(state)).status).toBe(403);
  vi.useRealTimers();
  expect(exchange).not.toHaveBeenCalled();
  expect((await comeBack(state)).headers.get("location")).toContain(`/clients/${mine}`);
});

it("answers a sign-in started in a window to that window", async () => {
  const state = stateOf(await start("popup=1"));
  expect(await (await comeBack(state)).text()).toContain('postMessage({"ok":true');
  const refused = await (await comeBack(`${state}x`)).text();
  expect(refused).toContain('postMessage({"ok":false');
  expect(refused).toContain("not started here");
  exchange.mockClear();
});

it("lets each person connect only what is theirs to connect", async () => {
  const person = (role: User["role"]) => {
    const user = db
      .insert(users)
      .values({ email: `${role}@example.com`, passwordHash: "x", role, active: true })
      .returning()
      .get();
    db.insert(clientMembers).values({ userId: user.id, clientId: mine }).run();
    return user;
  };
  const own = `clientId:${mine}`;
  const other = `clientId:${theirs}`;
  const shared = ["", "popup", "ads", `${own}|ads`, "clientId:0"];
  const cases: [User | null, string[], string[]][] = [
    [null, [], [own, ...shared]],
    [person("viewer"), [], [own, ...shared]],
    [person("member"), [own], [other, ...shared]],
    [person("manager"), [own, other], shared],
    [person("owner"), [own, other, ...shared], []],
  ];
  // The same request, as the first address writes it.
  const query = (state: string) =>
    state
      .split("|")
      .map((part) => (part.includes(":") ? part.replace(":", "=") : `${part}=1`))
      .join("&");

  const signed = (state: string) =>
    signInState({
      popup: state.includes("popup"),
      clientId: Number(state.match(/clientId:(\d+)/)?.[1]) || null,
      ads: state.includes("ads"),
    });

  for (const [user, allowed, refused] of cases) {
    session.user = user;
    for (const state of refused) {
      const who = `${user?.role} ${state}`;
      expect((await start(query(state))).status, who).toBe(403);
      // Even with a state signed for them.
      const text = await (await comeBack(await signed(state))).text();
      expect(text, who).toMatch(/Sign in first|read-only|Client not found|Only the workspace owner/);
      expect(exchange, who).not.toHaveBeenCalled();
    }
    for (const state of allowed) {
      const who = `${user?.role} ${state}`;
      const started = await start(query(state));
      expect(started.status, who).toBe(307);
      const answer = stateOf(started);
      // A link somebody else prepared, opened by this person.
      session.user = { ...user!, id: 999 };
      expect((await comeBack(answer)).status === 403 || /popup/.test(state), who).toBe(true);
      expect(exchange, who).not.toHaveBeenCalled();
      session.user = user;
      await comeBack(answer);
      expect(exchange, who).toHaveBeenCalled();
      exchange.mockClear();
    }
    if (user?.role === "member") {
      expect(tokenOf(mine)).toBeTruthy();
      expect(tokenOf(theirs)).toBeNull();
    }
  }
});
