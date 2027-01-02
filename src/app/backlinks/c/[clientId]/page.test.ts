import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import { db } from "@/db/client";
import { backlinks, clients } from "@/db/schema";

const redirect = vi.hoisted(() => vi.fn());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<object>()),
  redirect,
  useRouter: () => ({ refresh: () => {} }),
  usePathname: () => "/",
}));
const { default: ClientBacklinks } = await import("./page");
const { default: Backlinks } = await import("@/app/backlinks/page");

let id = 0;
type Query = { status?: string; page?: string; embed?: string };
const show = async (query: Query = {}) =>
  renderToStaticMarkup(
    await ClientBacklinks({
      params: Promise.resolve({ clientId: String(id) }),
      searchParams: Promise.resolve(query),
    }),
  );
const shown = (html: string) => [...html.matchAll(/href="https:\/\/(l\d+)\.example\/"/g)].map((m) => m[1]);
/** The address behind a link, by its text. */
const linkTo = (html: string, text: string) =>
  html.match(new RegExp(`<a[^>]*href="([^"]*)"[^>]*>${text}`))?.[1].replaceAll("&amp;", "&");

const addLinks = (count: number, from = 0, more: Partial<typeof backlinks.$inferInsert> = {}) => {
  for (let i = from; i < from + count; i++)
    db.insert(backlinks)
      .values({
        clientId: id,
        sourceUrl: `https://l${i}.example/`,
        sourceDomain: `l${i}.example`,
        // An import saves all its links in the same second.
        firstSeen: new Date(1_000_000),
        ...more,
      })
      .run();
};

beforeEach(() => {
  redirect.mockReset();
  db.delete(clients).run();
  id = db.insert(clients).values({ name: "mine", url: "https://mine.example/" }).returning().get().id;
});

it("shows a hundred links at a time, each of them once", async () => {
  addLinks(250);
  const pages = [await show(), await show({ page: "2" }), await show({ page: "3" })];
  expect(pages.map((html) => shown(html).length)).toEqual([100, 100, 50]);
  expect(new Set(pages.flatMap(shown)).size).toBe(250);
  // The newest first, also among links saved in the same second.
  expect(shown(pages[0])[0]).toBe("l249");
  expect(pages[1]).toContain("101–200 of 250");

  expect(linkTo(pages[0], "Previous")).toBeUndefined();
  expect(linkTo(pages[0], "Next")).toBe(`/backlinks/c/${id}?page=2`);
  expect(linkTo(pages[1], "Previous")).toBe(`/backlinks/c/${id}`);
  expect(linkTo(pages[2], "Next")).toBeUndefined();
});

it("offers no pages when one is enough", async () => {
  addLinks(100);
  const html = await show();
  expect(shown(html)).toHaveLength(100);
  expect(html).not.toContain("Next");
});

it.each(["0", "-1", "x", "1.5", "1e999"])("shows the first page for page=%s", async (page) => {
  addLinks(101);
  const html = await show({ page });
  expect(shown(html)[0]).toBe("l100");
  expect(html).toContain("1–100 of 101");
});

it("shows the last page when there are fewer links than there were", async () => {
  // Removing the only link of page 2 leaves the address at page 2.
  addLinks(100);
  expect(shown(await show({ page: "2" }))).toHaveLength(100);
});

it("counts every link, and lists the ones of one status", async () => {
  addLinks(120);
  addLinks(101, 200, { status: "lost" });
  addLinks(1, 400, { status: "disavow" });
  const all = await show();
  expect(all).toContain("Disavow file (1)");
  expect(linkTo(all, "Lost \\(101\\)")).toBe(`/backlinks/c/${id}?status=lost`);

  const lost = await show({ status: "lost", embed: "1" });
  expect(shown(lost)).toHaveLength(100);
  expect(shown(lost)[0]).toBe("l300");
  expect(lost).toContain("1–100 of 101");
  expect(linkTo(lost, "Next")).toBe(`/backlinks/c/${id}?status=lost&page=2&embed=1`);
  expect(linkTo(lost, "All \\(222\\)")).toBe(`/backlinks/c/${id}?embed=1`);
  expect(shown(await show({ status: "disavow" }))).toEqual(["l400"]);
  expect(shown(await show({ status: "nonsense" }))).toHaveLength(100);
});

it("does not say that nothing is tracked when only the filter is empty", async () => {
  addLinks(1);
  const html = await show({ status: "lost" });
  expect(html).toContain("No lost links");
  expect(html).not.toContain("No backlinks tracked yet");
  expect(linkTo(html, "All \\(1\\)")).toBe(`/backlinks/c/${id}`);
});

it("counts only this client's links", async () => {
  addLinks(1);
  const other = db.insert(clients).values({ name: "other", url: "https://o.example/" }).returning().get().id;
  addLinks(3, 10, { clientId: other });
  const html = await show();
  expect(shown(html)).toEqual(["l0"]);
  expect(linkTo(html, "All \\(1\\)")).toBeDefined();
});

it("opens the list that advice about lost links points to", async () => {
  const open = (query: object) =>
    Backlinks({ searchParams: Promise.resolve({ clientId: String(id), ...query }) });
  await open({ status: "lost" });
  expect(redirect).toHaveBeenLastCalledWith(`/backlinks/c/${id}?status=lost`);
  await open({ status: "lost", embed: "1" });
  expect(redirect).toHaveBeenLastCalledWith(`/backlinks/c/${id}?status=lost&embed=1`);
  await open({});
  expect(redirect).toHaveBeenLastCalledWith(`/backlinks/c/${id}`);
});
