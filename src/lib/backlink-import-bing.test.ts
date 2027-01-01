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
  totalPages: number;
};
let asked: string[] = [];

beforeEach(async () => {
  await setSetting("bing.api_key", "key");
  db.delete(clients).run();
  id = db.insert(clients).values({ name: "mine", url: SITE }).returning().get().id;
  asked = [];
  bing = {
    sites: [{ Url: SITE, IsVerified: true }],
    pages: [SITE],
    links: () => ["http://example.com/page1.html"],
    totalPages: 1,
  };
  vi.stubGlobal("fetch", async (input: string) => {
    const url = new URL(input);
    const method = url.pathname.split("/").pop();
    asked.push(`${method} ${url.searchParams.get("page") ?? ""}`.trim());
    if (method === "GetUserSites") return Response.json({ d: bing.sites });
    if (method === "GetLinkCounts")
      return Response.json({
        d: {
          __type: "LinkCounts:#Microsoft.Bing.Webmaster.Api",
          Links: bing.pages.map((Url) => ({ Count: 14, Url })),
          TotalPages: 1,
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

it("brings a lost link back with a clean record", async () => {
  const lost = known("http://example.com/page1.html", { status: "lost", missStreak: 2 });
  expect(await importBingBacklinks(id)).toMatchObject({ added: 0, updated: 1 });
  expect(row(lost)).toMatchObject({ status: "active", missStreak: 0 });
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

it("does not promise that another run goes further than this one", async () => {
  bing.pages = Array.from({ length: 60 }, (_, i) => `${SITE}${i}`);
  const { note, scannedPages } = await importBingBacklinks(id);
  expect(scannedPages).toBe(50);
  expect(note).toContain("there may be more links");
  expect(note).not.toContain("Run it again");
});

it("uses the verified one when Bing lists the site twice", async () => {
  bing.sites = [
    { Url: "http://mine.example/", IsVerified: false },
    { Url: SITE, IsVerified: true },
  ];
  expect(await importBingBacklinks(id)).toMatchObject({ ok: true, added: 1 });
});
