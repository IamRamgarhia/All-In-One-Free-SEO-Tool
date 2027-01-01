import { describe, expect, it, vi } from "vitest";
import { discoverBacklinks } from "./backlink-discovery";
import { syncBacklinks } from "./backlink-sync";
import { linkIntersect } from "./link-intersect";

const { search, fetchPage, insert } = vi.hoisted(() => ({
  search: vi.fn(),
  fetchPage: vi.fn(),
  insert: vi.fn(),
}));
vi.mock("./link-prospector", () => ({ searchWeb: search }));
vi.mock("./url-guard", () => ({ guardedFetch: fetchPage }));
vi.mock("@/db/client", () => ({
  db: {
    select: (fields: { url?: unknown }) => ({
      from: () => ({
        where: () =>
          fields.url
            ? { limit: () => [{ id: 1, url: "target.test" }] }
            : [],
      }),
    }),
    insert: () => ({ values: insert }),
  },
}));

const link = '<a href="https://target.test/">Target</a>';
function candidates(...paths: string[]) {
  vi.clearAllMocks();
  search.mockResolvedValue(paths.map((p) => ({ url: `https://source.test/${p}` })));
  fetchPage.mockImplementation(async (url: string) => {
    const html = { headers: { "content-type": "text/html" } };
    switch (new URL(url).pathname) {
      case "/error": throw new Error("timeout");
      case "/denied": return new Response(link, { ...html, status: 403 });
      case "/plain": return new Response(link);
      case "/empty": return new Response("  ", html);
      case "/challenge": return new Response(`Checking your browser before ${link}`, html);
      case "/mention": return new Response("<p>target.test</p>", html);
      default: return new Response(link, html);
    }
  });
}

describe("unreadable backlink candidates", () => {
  it("counts failed reads separately from verified links and readable mentions", async () => {
    candidates("error", "denied", "plain", "empty", "challenge", "mention", "link");
    const result = await discoverBacklinks({ targetDomain: "target.test" });
    expect(result).toMatchObject({ candidates: 7, pagesUnreachable: 5, verified: 1, mentions: 1 });
    expect(result.links.map((l) => l.url)).toEqual(["https://source.test/link", "https://source.test/mention"]);
    expect(result.errors).toEqual([expect.stringContaining("5 candidate pages")]);
  });

  it("does not treat intentionally skipped checks as failures", async () => {
    candidates("error");
    const result = await discoverBacklinks({ targetDomain: "target.test", skipVerify: true });
    expect(result).toMatchObject({ mentions: 1, pagesUnreachable: 0, errors: [] });
    expect(fetchPage).not.toHaveBeenCalled();
  });

  it("does not infer a competitive gap from a challenge page", async () => {
    candidates("challenge");
    const result = await linkIntersect({ yourDomain: "ours.test", competitorDomains: ["target.test"] });
    expect(result).toMatchObject({ gaps: [], stats: { pagesRead: 0, pagesUnreachable: 1 } });
  });

  it("reports a partial sync but stores the confirmed link", async () => {
    candidates("challenge", "link", "mention");
    const result = await syncBacklinks({ clientId: 1 });
    expect(result).toMatchObject({ verified: 1, added: 1, pagesUnreachable: 1, errors: [expect.any(String)] });
    expect(insert).toHaveBeenCalledWith([expect.objectContaining({ sourceUrl: "https://source.test/link" })]);
  });

  it("preserves the warning even when no links could be verified", async () => {
    candidates("error");
    const result = await syncBacklinks({ clientId: 1 });
    expect(result).toMatchObject({ verified: 0, pagesUnreachable: 1, errors: [expect.any(String)] });
    expect(insert).not.toHaveBeenCalled();
  });
});
