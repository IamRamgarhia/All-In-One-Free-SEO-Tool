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
}));
const { GET: auth } = await import("./auth/route");
const { GET: callback } = await import("./callback/route");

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
  expect((await start("")).headers.get("location")).toContain("accounts.google.com");
  expect((await comeBack("")).headers.get("location")).toBe("/settings/google?connected=1");
  expect(await getSetting("google.refresh_token")).toBeTruthy();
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

  for (const [user, allowed, refused] of cases) {
    session.user = user;
    for (const state of refused) {
      const who = `${user?.role} ${state}`;
      expect((await start(query(state))).status, who).toBe(403);
      const text = await (await comeBack(state)).text();
      expect(text, who).toMatch(/Sign in first|read-only|Client not found|Only the workspace owner/);
      expect(exchange, who).not.toHaveBeenCalled();
    }
    for (const state of allowed) {
      const who = `${user?.role} ${state}`;
      expect((await start(query(state))).status, who).toBe(307);
      await comeBack(state);
      expect(exchange, who).toHaveBeenCalled();
      exchange.mockClear();
    }
    if (user?.role === "member") {
      expect(tokenOf(mine)).toBeTruthy();
      expect(tokenOf(theirs)).toBeNull();
    }
  }
});
