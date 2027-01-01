import { readdirSync, readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { db } from "@/db/client";
import { audits, clients, tasks } from "@/db/schema";

const auth = vi.hoisted(() => ({
  accounts: true,
  user: null as { id: number; role: string } | null,
}));
vi.mock("./auth", () => ({
  accountsEnabled: () => auth.accounts,
  currentUser: async () => auth.user,
  seesAllClients: (role: string) => role === "owner",
  visibleClientIds: () => [7],
}));
// Outside a render React's cache() does not remember, so each call is fresh.
vi.mock("./action-guard", () => ({ guardAction: async () => {} }));
const { canAccessClient, clientScope, exportScope } = await import("./client-scope");
const exported = () => exportScope(clients.id, new Request("http://localhost/x.csv"));

it("shows nothing when accounts exist and the session is no longer valid", async () => {
  // The proxy checks only the cookie's signature, so a deactivated member
  // still gets here. Having no user used to mean "see every client".
  expect(await canAccessClient(7)).toBe(false);
  expect(await clientScope()).toBeDefined();
  expect(await exported()).toBeDefined();
});

it("keeps solo installs, owners and members as they were", async () => {
  auth.user = { id: 1, role: "member" };
  expect([await canAccessClient(7), await canAccessClient(8)]).toEqual([true, false]);
  auth.user = { id: 1, role: "owner" };
  expect(await canAccessClient(8)).toBe(true);
  auth.accounts = false;
  auth.user = null;
  expect(await canAccessClient(8)).toBe(true);
  expect(await exported()).toBeUndefined();
});

it("keeps another client's rows out of a search", async () => {
  auth.accounts = true;
  auth.user = { id: 1, role: "member" };
  for (const [id, name] of [[7, "mine"], [8, "theirs"]] as const) {
    db.insert(clients).values({ id, name: `zebra ${name}`, url: "https://a.example" }).run();
    db.insert(tasks).values({ clientId: id, title: `zebra task ${name}` }).run();
  }
  const { search } = await import("@/app/search/actions");
  const titles = async () => (await search("zebra")).hits.map((h) => h.title).sort();
  expect(await titles()).toEqual(["zebra mine", "zebra task mine"]);
  // A number also looks up an audit by its id.
  const audit = db.insert(audits).values({ clientId: 8 }).returning().get();
  const found = async () =>
    (await search(String(audit.id))).hits.filter((h) => h.type === "audit").length;
  expect(await found()).toBe(0);
  auth.user = { id: 1, role: "owner" };
  expect(await found()).toBe(1);
  expect(await titles()).toHaveLength(4);
});

it("has every page under a client's address check access itself", () => {
  // The layout above it answers 404, but Next renders the page alongside
  // the layout, and the refused answer still carried the whole page.
  const pages = readdirSync("src/app", { recursive: true, encoding: "utf8" })
    .map((f) => `src/app/${f.replaceAll("\\", "/")}`)
    .filter((f) => /\/(\[clientId\]|clients\/\[id\])\/(.*\/)?page\.tsx$/.test(f));
  expect(pages.length).toBeGreaterThan(30);
  const unchecked = pages.filter((f) => {
    const src = readFileSync(f, "utf8");
    return !/^"use client"/m.test(src) && !/await (assertClientParam|canAccessClient)\(/.test(src);
  });
  expect(unchecked).toEqual([]);
});

it("has every settings page ask who is looking before it reads anything", () => {
  const pages = readdirSync("src/app/settings", { recursive: true, encoding: "utf8" })
    .filter((f) => /(^|[\\/])page\.tsx$/.test(f))
    .map((f) => `src/app/settings/${f.replaceAll("\\", "/")}`);
  expect(pages.length).toBeGreaterThan(8);
  const unchecked = pages.filter(
    (f) =>
      !/export default async function \w+\([^{]*(\{[^}]*\}[^{]*)*\{\n  if \(!\(await maySeeSettings\(\)\)\) return null;/.test(
        readFileSync(f, "utf8"),
      ),
  );
  expect(unchecked).toEqual([]);
});

/** What a call is given, from just after its opening parenthesis. */
function argumentsAt(src: string, start: number): string {
  let end = start;
  for (let depth = 1; depth > 0 && end < src.length; end++)
    depth += src[end] === "(" ? 1 : src[end] === ")" ? -1 : 0;
  return src.slice(start, end);
}

it("has every page and action pass the scope to a query that takes one", () => {
  // The parameter is optional, because background jobs have nobody to scope
  // to, so leaving it out on a page would compile.
  const read = (dir: string) =>
    readdirSync(dir, { recursive: true, encoding: "utf8" })
      .filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f))
      .map((f) => [`${dir}/${f.replaceAll("\\", "/")}`, readFileSync(`${dir}/${f}`, "utf8")]);
  const scoped = read("src/lib").flatMap(([, src]) =>
    src
      .split(/^(?=export async function )/m)
      .filter((part) => /^export async function/.test(part) && /\bscope\?: SQL/.test(part))
      .map((part) => part.match(/function (\w+)/)![1]),
  );
  expect(scoped.length).toBeGreaterThan(15);
  const unscoped = [...read("src/app"), ...read("src/components")].flatMap(([file, src]) =>
    [...src.matchAll(new RegExp(`\\b(${scoped.join("|")})\\(`, "g"))]
      // Asking for one client is a scope too: the page has checked that client.
      .filter((m) => !/[sS]cope|\bown[A-Z]|\bclientId\b/.test(argumentsAt(src, m.index + m[0].length)))
      .map((m) => `${file} → ${m[1]}`),
  );
  expect(unscoped).toEqual([]);
});
