import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Every exported server action must start with `await guardAction(...)`.
 *
 * Roles were enforced by page layouts only, and a server action can be
 * POSTed directly with any arguments — so a "read-only" viewer could
 * delete clients and a manager could replace API keys. This test is what
 * stops the next action from being added without the check.
 */

// Deliberately public: they serve people who will never have an account.
const PUBLIC_ACTION_FILES = new Set([
  "src/app/embed/grader/actions.ts", // embeddable grader on the agency's site
  "src/app/portal/[token]/chat-actions.ts", // client portal, authorised by its share token
]);

// Ids of things that belong to the whole workspace, not to one client.
const NOT_A_CLIENTS_ROW = new Set([
  // Leads and news feeds are shared by the workspace.
  "captureLead", "setLeadStatus", "setLeadNotes", "convertLeadToClient", "deleteLead",
  "createProposal", "buildProposal",
  "deleteOneItem", "removeFeed", "toggleFeed",
  // Entries of a built-in list, or ids on the client's own connected site.
  "generateGuestPost", "suggestGuestPostTitles", "pushImageAltFix",
]);

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = path.join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const ROOT = process.cwd();
const serverActionFiles = walk(path.join(ROOT, "src"))
  .filter((f) => /\.tsx?$/.test(f) && !f.endsWith(".test.ts"))
  .map((f) => path.relative(ROOT, f).split(path.sep).join("/"))
  .filter((f) => /^["']use server["'];?/m.test(readFileSync(f, "utf8")));

describe("server action guard coverage", () => {
  it("finds the server action files", () => {
    expect(serverActionFiles.length).toBeGreaterThan(100);
  });

  it("every exported server action starts with guardAction()", () => {
    const missing: string[] = [];
    for (const file of serverActionFiles) {
      if (PUBLIC_ACTION_FILES.has(file)) continue;
      const src = readFileSync(file, "utf8");
      const re = /^export async function\s+(\w+)/gm;
      let m: RegExpExecArray | null;
      while ((m = re.exec(src))) {
        // The guard must be the first statement of the body. Look at the
        // text between this export and the next one.
        const rest = src.slice(m.index);
        const next = rest.slice(1).search(/^export /m);
        const body = next === -1 ? rest : rest.slice(0, next + 1);
        const firstStatement = body
          .slice(body.indexOf("{", body.indexOf(")")))
          .match(/\{\s*([^\n]*)/);
        const guarded =
          /await guard(Action|Row)\(/.test(firstStatement?.[1] ?? "") ||
          /\n  await guard(Action|Row)\(/.test(body);
        if (!guarded) missing.push(`${file} → ${m[1]}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("checks whose row it is when an action is given a row's id", () => {
    // A client id sent next to it proves nothing, so it does not count.
    const unchecked: string[] = [];
    for (const file of serverActionFiles) {
      const src = readFileSync(file, "utf8");
      const actions = src.split(/^(?=export async function )/m).slice(1);
      for (const body of actions) {
        const name = body.match(/function\s+(\w+)/)![1];
        if (/guardAction\("settings"/.test(body) || NOT_A_CLIENTS_ROW.has(name)) continue;
        const ids = [
          ...body.slice(0, body.search(/\)\s*(:\s*Promise|\{)/)).matchAll(/\b(id|ids|\w+Ids?)\??: number/g),
          ...body.matchAll(/formData\.get\("(id|\w+Id)"\)/g),
        ]
          .map((m) => m[1])
          .filter((id) => !/^clientIds?$/.test(id) && !body.includes(`guardAction("edit", formData.get("${id}"))`));
        // Or the query itself asks for the row AND the client, or only someone
        // who sees every client gets this far.
        const inQuery = /\.clientId, clientId\)|ownItem\(itemId, clientId\)|canSeeClient\(|if \(!\(await seesEveryClient\(\)\)\) return/.test(body);
        if (ids.length > 0 && !/guardRow\(/.test(body) && !inQuery) {
          unchecked.push(`${file} → ${name} (${[...new Set(ids)].join(", ")})`);
        }
      }
    }
    expect(unchecked).toEqual([]);
  });

  it("checks the client when an action is given one", () => {
    const unchecked: string[] = [];
    for (const file of serverActionFiles) {
      if (PUBLIC_ACTION_FILES.has(file)) continue;
      const src = readFileSync(file, "utf8");
      for (const body of src.split(/^(?=export async function )/m).slice(1)) {
        const params = body.slice(0, body.search(/\)\s*(:\s*Promise|\{)/));
        const given =
          /\bclientIds?\??: /.test(params) ||
          /formData\.get\("clientId"\)|\b(input|opts|args|data)\??\.clientIds?\b/.test(body);
        const checked =
          /guardAction\(\s*"\w+",[^;]*\bclientId\b/.test(body) ||
          /guardAction\("settings"|await visibleClientIds\(/.test(body);
        if (given && !checked) unchecked.push(`${file} → ${body.match(/function\s+(\w+)/)![1]}`);
      }
    }
    expect(unchecked).toEqual([]);
  });

  it("only allows exports that can be guarded", () => {
    // `export const x = async () => …` would slip past the check above.
    const offenders = serverActionFiles.filter((f) =>
      /^export (const|let|default)\b/m.test(readFileSync(f, "utf8")),
    );
    expect(offenders).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// The guard's decisions
// ---------------------------------------------------------------------------

const state = vi.hoisted(() => ({
  headers: null as Headers | null,
  accounts: true,
  user: null as { id: number; role: string } | null,
  visible: new Set<number>(),
}));

vi.mock("next/headers", () => ({
  headers: async () => {
    if (!state.headers) throw new Error("outside a request scope");
    return state.headers;
  },
}));

vi.mock("./auth", () => ({
  accountsEnabled: () => state.accounts,
  currentUser: async () => state.user,
  canEdit: (role: string) => role !== "viewer",
  canManageSettings: (role: string) => role === "owner",
  canSeeClient: async (user: { role: string }, id: number) =>
    user.role === "owner" || user.role === "manager" || state.visible.has(id),
}));

const { guardAction } = await import("./action-guard");

const actionRequest = () => new Headers({ "next-action": "abc123" });

describe("guardAction", () => {
  beforeEach(() => {
    state.headers = actionRequest();
    state.accounts = true;
    state.user = { id: 1, role: "owner" };
    state.visible = new Set();
  });

  it("lets background jobs through (no request scope)", async () => {
    state.headers = null;
    state.user = null;
    await expect(guardAction("settings")).resolves.toBeUndefined();
  });

  it("lets page renders through (not a server-action request)", async () => {
    state.headers = new Headers({ accept: "text/html" });
    state.user = { id: 2, role: "viewer" };
    await expect(guardAction("edit")).resolves.toBeUndefined();
  });

  it("treats a form POST as an action even without the header", async () => {
    state.headers = new Headers({ "content-type": "multipart/form-data; boundary=x" });
    state.user = { id: 2, role: "viewer" };
    await expect(guardAction("edit")).rejects.toThrow(/read-only/);
  });

  it("is a no-op on installs without accounts", async () => {
    state.accounts = false;
    state.user = null;
    await expect(guardAction("settings")).resolves.toBeUndefined();
  });

  it("requires a signed-in user", async () => {
    state.user = null;
    await expect(guardAction("read")).rejects.toThrow(/Sign in/);
  });

  it("keeps viewers read-only", async () => {
    state.user = { id: 2, role: "viewer" };
    state.visible.add(5);
    await expect(guardAction("read", 5)).resolves.toBeUndefined();
    await expect(guardAction("edit", 5)).rejects.toThrow(/read-only/);
  });

  it("keeps settings owner-only", async () => {
    state.user = { id: 3, role: "manager" };
    await expect(guardAction("edit", 9)).resolves.toBeUndefined();
    await expect(guardAction("settings")).rejects.toThrow(/owner/);
  });

  it("keeps members to their assigned clients", async () => {
    state.user = { id: 4, role: "member" };
    state.visible.add(7);
    await expect(guardAction("edit", 7)).resolves.toBeUndefined();
    await expect(guardAction("edit", "7")).resolves.toBeUndefined();
    await expect(guardAction("edit", 8)).rejects.toThrow(/not found/);
    // A missing or non-numeric client id is not a client restriction.
    await expect(guardAction("edit", null)).resolves.toBeUndefined();
  });
});
