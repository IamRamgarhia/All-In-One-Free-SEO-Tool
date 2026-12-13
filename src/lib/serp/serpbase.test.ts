import { describe, expect, it } from "vitest";
import {
  createSerpBaseProvider,
  describeSerpBaseStatus,
  parseSerpBaseResults,
} from "./serpbase";

/**
 * The SerpBase rank source parses a third party's envelope, so it needs
 * fixture tests — standing rule 1.
 *
 * The failure this file exists for is more specific than a stopped
 * source. SerpBase answers HTTP 200 for a bad key, an empty balance and a
 * rate limit alike, with the real outcome in a `status` field and no
 * `organic` list at all. A provider that checked `res.ok` and then read
 * `organic` would record all three as "this domain is not ranking" — a
 * fabricated drop in history — while looking completely healthy.
 *
 * The fixtures below are written from the documented envelope plus one
 * live call made with an invalid key (HTTP 200, `status: 1001`,
 * `error: "invalid API key"`, `credits_charged: 0`), and say so: no
 * fixture here claims to be a captured success response, because there is
 * no key on this machine to capture one with.
 */

const json = (
  body: unknown,
  init: Partial<{ status: number; text: string }> = {},
) =>
  Promise.resolve({
    ok: (init.status ?? 200) < 400,
    status: init.status ?? 200,
    text: () => Promise.resolve(init.text ?? JSON.stringify(body)),
  } as Response);

/** Shape per the documented Google Web Search response. */
const SERPBASE_BODY = {
  status: 0,
  credits_charged: 1,
  request_id: "r-4b27fe8a36d9ac303a5da7dd",
  elapsed_ms: 912,
  product_id: "google_web_search",
  organic: [
    {
      position: 1,
      rank: 1,
      link: "https://runnersworld.com/shoes",
      title: "Best shoes",
      display_link: "www.runnersworld.com",
    },
    { position: 2, rank: 2, link: "https://example.com/running", title: "Ours" },
    // Same page, different query string — one result, not two.
    { position: 3, rank: 3, link: "https://runnersworld.com/shoes?utm=x", title: "dupe" },
    { position: 4, rank: 4, link: "https://nike.com/running", title: "Nike" },
  ],
};

describe("parseSerpBaseResults", () => {
  it("keeps rank order and dedupes the same page", () => {
    expect(parseSerpBaseResults(SERPBASE_BODY)).toEqual([
      "https://runnersworld.com/shoes",
      "https://example.com/running",
      "https://nike.com/running",
    ]);
  });

  it("survives a shape it does not recognise", () => {
    for (const junk of [
      null,
      undefined,
      {},
      { organic: "nope" },
      { organic: [null, 5] },
      { status: 1001, error: "invalid API key", organic: undefined },
    ]) {
      expect(parseSerpBaseResults(junk)).toEqual([]);
    }
  });

  it("drops rows that are not usable as URLs", () => {
    const body = {
      organic: [
        { link: "javascript:alert(1)" },
        { link: "not a url" },
        { link: "" },
        { link: 42 },
        { title: "no link at all" },
        { link: "https://example.com/ok" },
      ],
    };
    expect(parseSerpBaseResults(body)).toEqual(["https://example.com/ok"]);
  });

  it("reads url when a row ships only that field", () => {
    // The documented row carries both `link` and `url`; a row with one of
    // them is still a result and must not silently disappear.
    const body = {
      organic: [
        { url: "https://example.com/only-url" },
        { link: "https://example.com/both", url: "https://example.com/both" },
        { link: "", url: "https://example.com/empty-link" },
      ],
    };
    expect(parseSerpBaseResults(body)).toEqual([
      "https://example.com/only-url",
      "https://example.com/both",
      "https://example.com/empty-link",
    ]);
  });

  it("does not count a Google redirect wrapper as a result", () => {
    // `source_url` on organic rows is google.com/goto?url=…; if that ever
    // reaches `link`, matching against a tracked domain would compare
    // against google.com and report a false miss.
    const body = {
      organic: [
        { link: "https://www.google.com/goto?url=CAESdAHrOzAVQPT8-1-RxOq" },
        { url: "https://www.google.com/url?q=https://example.com/wrapped" },
        { link: "https://example.com/real" },
      ],
    };
    expect(parseSerpBaseResults(body)).toEqual(["https://example.com/real"]);
  });
});

describe("describeSerpBaseStatus", () => {
  it("names a different fix for each cause", () => {
    expect(describeSerpBaseStatus(1001, "")).toMatch(/rejected the API key/i);
    expect(describeSerpBaseStatus(1020, "")).toMatch(/out of credits/i);
    expect(describeSerpBaseStatus(1029, "")).toMatch(/rate-limited/i);
    expect(describeSerpBaseStatus(1003, "product paused")).toMatch(/product paused/);
    expect(describeSerpBaseStatus(1502, "upstream fetch failed")).toMatch(
      /upstream failed/i,
    );
    // Unknown codes still say something usable rather than swallowing it.
    expect(describeSerpBaseStatus(1099, "")).toMatch(/status 1099/);
  });
});

describe("serpbase provider", () => {
  const provider = (fetchImpl: typeof fetch, apiKey = "k") =>
    createSerpBaseProvider({ apiKey, fetchImpl });

  it("finds the position and says which market it read", async () => {
    const p = provider((() => json(SERPBASE_BODY)) as unknown as typeof fetch);
    const r = await p.lookup({
      query: "best running shoes",
      domain: "example.com",
      country: "us",
      language: "en",
    });
    expect(r).toMatchObject({ ok: true, position: 2, resultsScanned: 3 });
    if (r.ok) {
      expect(r.detail).toMatch(/Google via SerpBase/);
      expect(r.detail).toMatch(/gl=US/);
      expect(r.detail).toMatch(/hl=en/);
    }
  });

  it("sends the documented request: POST, key in a header, json body", async () => {
    let seenUrl = "";
    let seenInit: RequestInit | undefined;
    const p = provider(((...args: unknown[]) => {
      seenUrl = String(args[0]);
      seenInit = args[1] as RequestInit;
      return json(SERPBASE_BODY);
    }) as unknown as typeof fetch);

    await p.lookup({ query: "coffee shops", domain: "example.com", country: "de" });

    expect(seenUrl).toBe("https://api.serpbase.dev/google/search");
    expect(seenInit?.method).toBe("POST");
    const headers = seenInit?.headers as Record<string, string>;
    expect(headers["x-api-key"]).toBe("k");
    expect(headers["content-type"]).toBe("application/json");
    expect(JSON.parse(String(seenInit?.body))).toEqual({ q: "coffee shops", gl: "DE" });
    // The key never travels in the query string — the API rejects that.
    expect(seenUrl).not.toContain("k");
  });

  it("reports a genuine miss as position null, still ok", async () => {
    // We got a full answer and the domain is not in it. That IS a result.
    const p = provider((() => json(SERPBASE_BODY)) as unknown as typeof fetch);
    const r = await p.lookup({ query: "x", domain: "absent.com" });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.position).toBeNull();
  });

  it("treats HTTP 200 with a bad-key status as a failure, with the request id", async () => {
    // The live shape, verbatim, from an invalid key: HTTP 200, no organic.
    const p = provider(
      (() =>
        json({
          credits_charged: 0,
          elapsed_ms: 0,
          error: "invalid API key",
          request_id: "r-c37b034ebcb24db39e30647d",
          status: 1001,
        })) as unknown as typeof fetch,
    );
    const r = await p.lookup({ query: "x", domain: "example.com" });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toMatch(/rejected the API key/i);
      expect(r.error).toContain("r-c37b034ebcb24db39e30647d");
    }
  });

  it("separates an empty balance from a rate limit from upstream trouble", async () => {
    const cases: [number, RegExp][] = [
      [1020, /out of credits/i],
      [1029, /rate-limited/i],
      [1502, /upstream failed/i],
      [1504, /upstream failed/i],
      [1000, /rejected the request parameters/i],
    ];
    for (const [status, expected] of cases) {
      const p = provider(
        (() => json({ status, error: "x", request_id: "r-1" })) as unknown as typeof fetch,
      );
      const r = await p.lookup({ query: "x", domain: "example.com" });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatch(expected);
    }
  });

  it("treats status 0 without an organic list as no answer", async () => {
    // Not "position 21+" — there is nothing to rank against, and writing
    // a drop into history that never happened is the bug this prevents.
    const p = provider((() => json({ status: 0, request_id: "r-2" })) as unknown as typeof fetch);
    const r = await p.lookup({ query: "x", domain: "example.com" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/no organic results/i);
  });

  it("names the HTTP status when the body isn't JSON at all", async () => {
    const p = provider(
      (() =>
        json(null, { status: 502, text: "<html>bad gateway</html>" })) as unknown as typeof fetch,
    );
    const r = await p.lookup({ query: "x", domain: "example.com" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/HTTP 502/);
  });

  it("will not call out with no key", async () => {
    let called = false;
    const p = provider(
      ((..._a: unknown[]) => {
        called = true;
        return json({});
      }) as unknown as typeof fetch,
      "   ",
    );
    const r = await p.lookup({ query: "x", domain: "example.com" });
    expect(r.ok).toBe(false);
    expect(called).toBe(false);
  });
});
