import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const settings = new Map<string, unknown>();
vi.mock("./settings-store", () => ({
  getSetting: async (k: string) => settings.get(k) ?? null,
  setSetting: async (k: string, v: unknown) => void settings.set(k, v),
  deleteSetting: async (k: string) => void settings.delete(k),
}));

import {
  describeYandexError,
  getYandexReport,
  parseYandexProblems,
  parseYandexQueries,
  parseYandexSites,
  readPastedToken,
  saveYandexToken,
} from "./yandex-webmaster";

/** Fixtures follow the example replies in Yandex's API docs. */

describe("reading Yandex replies", () => {
  it("lists sites, with the readable address", () => {
    expect(
      parseYandexSites({
        hosts: [
          {
            host_id: "http:ya.ru:80",
            ascii_host_url: "http://xn--d1acpjx3f.xn--p1ai/",
            unicode_host_url: "http://яндекс.рф/",
            verified: true,
          },
          { verified: true },
        ],
      }),
    ).toEqual([{ id: "http:ya.ru:80", url: "http://яндекс.рф/", verified: true }]);
  });

  it("works out CTR, and leaves a missing number missing", () => {
    const r = parseYandexQueries({
      queries: [
        {
          query_text: "gym",
          indicators: { TOTAL_SHOWS: 200, TOTAL_CLICKS: 10, AVG_SHOW_POSITION: 4.5 },
        },
        { query_text: "loft", indicators: { TOTAL_SHOWS: 5 } },
      ],
      date_from: "2016-01-01",
      date_to: "2016-01-07T00:00:00,000+0300",
      count: "300",
    });
    expect(r.from).toBe("2016-01-01");
    expect(r.to).toBe("2016-01-07");
    expect(r.rows[0]).toMatchObject({ ctr: 0.05, position: 4.5 });
    // Not zero clicks: Yandex did not say.
    expect(r.rows[1]).toMatchObject({ clicks: null, ctr: null, position: null });
  });

  it("shows only problems that are present, worst first", () => {
    const p = parseYandexProblems({
      problems: {
        NO_REGIONS: { severity: "RECOMMENDATION", state: "PRESENT" },
        NO_SITEMAPS: { severity: "POSSIBLE_PROBLEM", state: "ABSENT" },
        DNS_ERROR: { severity: "FATAL", state: "PRESENT" },
        THREATS: { severity: "FATAL", state: "UNDEFINED" },
      },
    });
    expect(p.map((x) => x.code)).toEqual(["DNS_ERROR", "NO_REGIONS"]);
  });

  it("survives a reply it does not recognise", () => {
    for (const junk of [null, undefined, {}, { hosts: "x", queries: 1, problems: [] }]) {
      expect(parseYandexSites(junk)).toEqual([]);
      expect(parseYandexQueries(junk).rows).toEqual([]);
      expect(parseYandexProblems(junk)).toEqual([]);
    }
  });

  it("says a different thing for each cause", () => {
    expect(describeYandexError(403, { error_code: "INVALID_OAUTH_TOKEN" })).toMatch(/token/);
    expect(describeYandexError(404, { error_code: "HOST_NOT_VERIFIED" })).toMatch(/verified/);
    expect(describeYandexError(429, { error_code: "QUOTA_EXCEEDED" })).toMatch(/limit/);
    expect(describeYandexError(500, null)).toMatch(/500/);
  });
});

describe("the pasted token", () => {
  it("accepts the token, the header form, or the whole address", () => {
    const t = "y0_FAKE-token_1234567890";
    expect(readPastedToken(` ${t} `)).toBe(t);
    expect(readPastedToken(`OAuth ${t}`)).toBe(t);
    expect(
      readPastedToken(`https://oauth.yandex.ru/verification_code#access_token=${t}&expires_in=1`),
    ).toBe(t);
    expect(readPastedToken("not a token")).toBeNull();
  });
});

describe("fetching a report", () => {
  const calls: { url: string; auth: string }[] = [];
  beforeEach(async () => {
    calls.length = 0;
    await saveYandexToken("y0_FAKE-token_1234567890");
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push({ url, auth: (init.headers as Record<string, string>).authorization });
      if (url.endsWith("/v4/user")) return Response.json({ user_id: 7 });
      if (url.includes("/diagnostics")) {
        return Response.json({ error_code: "HOST_NOT_LOADED" }, { status: 404 });
      }
      return Response.json({ searchable_pages_count: 12 });
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("keeps the rest of the page when one part fails", async () => {
    const r = await getYandexReport({
      hostId: "https:example.com:443",
      days: 30,
      now: new Date("2026-12-26T00:00:00Z"),
    });
    expect(r.summary).toMatchObject({ ok: true, data: { pagesInSearch: 12 } });
    expect(r.problems.ok).toBe(false);
    expect(calls.every((c) => c.auth === "OAuth y0_FAKE-token_1234567890")).toBe(true);
    const q = calls.find((c) => c.url.includes("/popular"))!.url;
    expect(q).toContain("/user/7/hosts/https:example.com:443/");
    expect(q).toContain("date_from=2026-11-26&date_to=2026-12-26");
  });

  it("stores the token encrypted", () => {
    expect(String(settings.get("yandex.oauth_token"))).not.toContain("FAKE");
  });

  it("refuses a site id that could change the request path", async () => {
    await expect(
      getYandexReport({ hostId: "https:a/../../x:443", days: null }),
    ).rejects.toThrow(/Pick a site/);
    expect(calls).toEqual([]);
  });
});
