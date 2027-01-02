import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { backlinks, clients } from "@/db/schema";
import { importBingBacklinks } from "./backlink-import-bing";
import { setSetting } from "./settings-store";

const SITE = "https://mine.example/";
let id = 0;
/** What the made-up Bing knows. Replies have the shape of Microsoft's docs. */
let bing: {
  sites: { Url: string; IsVerified: boolean }[];
  pages: string[];
  /** The links of one page of results, for one of the client's pages. */
  links: (target: string, page: number) => string[];
  /** How many pages of results Bing says there are, if it does. */
  totalPages?: number;
  countPages: number;
  /** Bing refuses the list of pages from this page of results on. */
  countsFail?: number;
};
let asked: string[] = [];
let signals: unknown[] = [];

beforeEach(async () => {
  await setSetting("bing.api_key", "key");
  db.delete(clients).run();
  id = db.insert(clients).values({ name: "mine", url: SITE }).returning().get().id;
  asked = [];
  signals = [];
  bing = {
    sites: [{ Url: SITE, IsVerified: true }],
    pages: [SITE],
    links: () => ["http://example.com/page1.html"],
    totalPages: 1,
    countPages: 1,
  };
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    signals.push(init?.signal);
    const method = url.pathname.split("/").pop();
    asked.push(`${method} ${url.searchParams.get("page") ?? ""}`.trim());
    if (method === "GetUserSites") return Response.json({ d: bing.sites });
    if (method === "GetLinkCounts" && Number(url.searchParams.get("page")) >= (bing.countsFail ?? 99))
      return new Response("slow down", { status: 429 });
    if (method === "GetLinkCounts")
      return Response.json({
        d: {
          __type: "LinkCounts:#Microsoft.Bing.Webmaster.Api",
          Links: bing.pages
            .slice(Number(url.searchParams.get("page")) * 50)
            .slice(0, 50)
            .map((Url, i) => ({ Count: i, Url })),
          TotalPages: bing.countPages,
        },
      });
    try {
      const Details = bing
        .links(url.searchParams.get("link")!, Number(url.searchParams.get("page")))
        .map((Url) => ({ __type: "LinkDetail:#Microsoft.Bing.Webmaster.Api", AnchorText: "link", Url }));
      return Response.json({
        d: {
          __type: "LinkDetails:#Microsoft.Bing.Webmaster.Api",
          Details,
          TotalPages: bing.totalPages,
        },
      });
    } catch {
      return new Response("slow down", { status: 429 });
    }
  });
});
afterEach(() => vi.unstubAllGlobals());

const saved = () => db.select().from(backlinks).all();
const known = (sourceUrl: string, more: Partial<typeof backlinks.$inferInsert> = {}) =>
  db
    .insert(backlinks)
    .values({ clientId: id, sourceUrl, sourceDomain: "x", ...more })
    .returning()
    .get().id;
const row = (rowId: number) => db.select().from(backlinks).where(eq(backlinks.id, rowId)).get();

it("saves the links Bing lists, once", async () => {
  bing.pages = [`${SITE}page`];
  expect(await importBingBacklinks(id)).toMatchObject({ ok: true, added: 1, updated: 0 });
  expect(saved()).toMatchObject([
    {
      clientId: id,
      sourceUrl: "http://example.com/page1.html",
      sourceDomain: "example.com",
      targetUrl: `${SITE}page`,
      anchorText: "link",
      source: "bing_wmt",
      status: "active",
    },
  ]);
  expect(await importBingBacklinks(id)).toMatchObject({ ok: true, added: 0, updated: 1 });
  expect(saved()).toHaveLength(1);
});

it("leaves a disavowed link as it is", async () => {
  const bad = known("http://example.com/page1.html", { status: "disavow" });
  expect(await importBingBacklinks(id)).toMatchObject({ added: 0, updated: 0 });
  expect(row(bad)?.status).toBe("disavow");
});

it("does not take Bing's word over what our own check saw", async () => {
  // Bing's list can be old; lost-link-check.ts opened the page and looked.
  const old = new Date(0);
  const address = "http://example.com/page1.html";
  const lost = known(address, { status: "lost", missStreak: 2, lastSeen: old });
  expect(await importBingBacklinks(id)).toMatchObject({ added: 0, updated: 1 });
  expect(row(lost)).toMatchObject({ status: "lost", missStreak: 2, lastSeen: old });
  db.update(backlinks).set({ status: "active", missStreak: 1 }).run();
  await importBingBacklinks(id);
  expect(row(lost)).toMatchObject({ status: "active", missStreak: 1, lastSeen: old });
});

it("knows a link it already has by another spelling of the address", async () => {
  known("http://Example.com/page1.html/");
  expect(await importBingBacklinks(id)).toMatchObject({ added: 0, updated: 1 });
});

it("does not count the client's own subdomains", async () => {
  bing.links = () => ["https://blog.mine.example/", "https://www.mine.example/", "https://notmine.example/"];
  await importBingBacklinks(id);
  expect(saved().map((r) => r.sourceUrl)).toEqual(["https://notmine.example/"]);
});

it("saves more links than one database query can take", async () => {
  bing.links = () => Array.from({ length: 33_000 }, (_, i) => `https://l${i}.example/`);
  expect(await importBingBacklinks(id)).toMatchObject({ ok: true, added: 33_000 });
});

it("asks for as many pages as Bing says there are", async () => {
  bing.totalPages = 2;
  bing.links = (_target, page) => [`https://l${page}.example/`];
  expect(await importBingBacklinks(id)).toMatchObject({ added: 2 });
  expect(asked.filter((a) => a.startsWith("GetUrlLinks"))).toEqual(["GetUrlLinks 0", "GetUrlLinks 1"]);
});

it("says so when Bing refuses, instead of reporting no links", async () => {
  bing.links = () => {
    throw new Error();
  };
  const refused = await importBingBacklinks(id);
  expect(refused).toMatchObject({ ok: false, error: expect.stringContaining("429") });

  // One of two pages failed: keep what came, and say what is missing.
  bing.pages = [SITE, `${SITE}b`];
  bing.links = (target) => {
    if (target !== SITE) throw new Error();
    return ["https://l.example/"];
  };
  expect(await importBingBacklinks(id)).toMatchObject({
    ok: true,
    added: 1,
    scannedPages: 1,
    note: expect.stringContaining("1 page could not be read"),
  });
});

it("starts with the pages that have the most links, whatever list they are on", async () => {
  bing.pages = Array.from({ length: 100 }, (_, i) => `${SITE}${i}`);
  bing.countPages = 2;
  const targets: string[] = [];
  bing.links = (target) => (targets.push(target), []);
  await importBingBacklinks(id);
  expect(asked.filter((a) => a.startsWith("GetLinkCounts"))).toHaveLength(2);
  expect(targets).toHaveLength(50);
  expect(targets).toContain(`${SITE}49`);
  expect(targets).toContain(`${SITE}99`);
  expect(targets).not.toContain(`${SITE}0`);
});

it.each([6, undefined])("says there may be more when it stops at five lists of %s", async (total) => {
  bing.totalPages = total;
  bing.links = (_target, page) => [`https://l${page}.example/`];
  expect(await importBingBacklinks(id)).toMatchObject({
    added: 5,
    note: expect.stringContaining("there may be more links"),
  });
});

it("counts a page it could read only partly as read", async () => {
  bing.totalPages = 2;
  bing.links = (_target, page) => {
    if (page === 1) throw new Error();
    return ["https://l.example/"];
  };
  const note = expect.stringContaining("1 page could not be read in full");
  expect(await importBingBacklinks(id)).toMatchObject({ ok: true, added: 1, scannedPages: 1, note });
  // Only the client's own links came before the refusal: not "rejected every request".
  bing.links = (_target, page) => {
    if (page === 1) throw new Error();
    return [`${SITE}own`];
  };
  expect(await importBingBacklinks(id)).toMatchObject({ ok: true, added: 0, scannedPages: 1, note });
});

it("gives up on a request that gets no answer", async () => {
  await importBingBacklinks(id);
  expect(signals.length).toBeGreaterThan(2);
  for (const signal of signals) expect(signal).toBeInstanceOf(AbortSignal);
});

it("does not promise that another run goes further than this one", async () => {
  bing.pages = Array.from({ length: 60 }, (_, i) => `${SITE}${i}`);
  bing.countPages = 2;
  const { note, scannedPages } = await importBingBacklinks(id);
  expect(scannedPages).toBe(50);
  expect(note).toContain("there may be more links");
  expect(note).not.toContain("Run it again");
});

it("uses the client's own address when Bing has several verified", async () => {
  bing.sites = [
    { Url: "http://mine.example/", IsVerified: true },
    { Url: SITE, IsVerified: true },
  ];
  const { resolveBingSite } = await import("./backlink-import-bing");
  expect(await resolveBingSite("https://mine.example/shop")).toEqual({ siteUrl: SITE });
  // Verified matters more: Bing shares nothing about the others.
  bing.sites[1].IsVerified = false;
  expect(await resolveBingSite(SITE)).toEqual({ siteUrl: "http://mine.example/" });
});

it("uses the verified one when Bing lists the site twice", async () => {
  bing.sites = [
    { Url: "http://mine.example/", IsVerified: false },
    { Url: SITE, IsVerified: true },
  ];
  expect(await importBingBacklinks(id)).toMatchObject({ ok: true, added: 1 });
});

it("says so when Bing refuses the rest of the list of pages", async () => {
  Object.assign(bing, { countPages: 2, countsFail: 1 });
  const { ok, added, note } = await importBingBacklinks(id);
  expect({ ok, added }).toEqual({ ok: true, added: 1 });
  expect(note).toMatch(/list of pages could not be read in full: .*429/);
  expect(note).toContain("there may be more links");
});

it("says there may be more when it read only the client's own links", async () => {
  bing.totalPages = 6;
  bing.links = () => [`${SITE}own`];
  const { added, note } = await importBingBacklinks(id);
  expect(added).toBe(0);
  expect(note).toContain("there may be more links");
});
