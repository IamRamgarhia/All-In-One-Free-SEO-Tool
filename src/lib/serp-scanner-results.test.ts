import { beforeEach, describe, expect, it, vi } from "vitest";

const settings: Record<string, unknown> = {};
vi.mock("./settings-store", () => ({
  getSetting: async (k: string) => settings[k] ?? null,
}));
vi.mock("./browser-pool", () => ({
  withBrowserContext: async () => {
    throw new Error("blocked");
  },
  withBrowserPage: vi.fn(),
}));

import { scanSerpResults } from "./serp-scanner";
import { searchWeb, SearchUnavailableError } from "./link-prospector";

const SEARX = {
  results: [
    { url: "https://one.example/a", title: "One &amp; <b>only</b>", content: "First", engine: "google" },
    { url: "https://www.client.example/b", title: "Two", content: "", engine: "google" },
  ],
};
const reply = (body: unknown, status = 200) =>
  vi.fn(async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));

beforeEach(() => {
  for (const k of Object.keys(settings)) delete settings[k];
  vi.unstubAllGlobals();
});

describe("a result list from SearXNG", () => {
  it("answers when the browser is blocked, and says what it did not look at", async () => {
    settings["serp.searxng_url"] = "http://localhost:8888";
    vi.stubGlobal("fetch", reply(SEARX));
    const r = await scanSerpResults({ query: "x", clientDomain: "client.example" });
    expect(r.ok).toBe(true);
    expect(r.source).toBe("SearXNG");
    // Not looked at is not "absent".
    expect(r.featuresRead).toBe(false);
    expect(r.topResults[0]).toMatchObject({ position: 1, title: "One & only", snippet: "First" });
    expect(r.topResults[1]).toMatchObject({ domain: "client.example", isClient: true, snippet: null });
  });

  it("asks in the country's language", async () => {
    settings["serp.searxng_url"] = "http://localhost:8888";
    const f = reply(SEARX);
    vi.stubGlobal("fetch", f);
    await scanSerpResults({ query: "x", country: "RO" });
    const [url] = f.mock.lastCall as unknown as [string | URL];
    expect(new URL(url).searchParams.get("language")).toMatch(/^ro/);
  });

  it("keeps both reasons when nothing answers", async () => {
    settings["serp.searxng_url"] = "http://localhost:8888";
    vi.stubGlobal("fetch", reply("no", 429));
    const r = await scanSerpResults({ query: "x" });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/blocked/);
    expect(r.error).toMatch(/SearXNG/);
  });
});

describe("searchWeb", () => {
  it("uses the configured source before DuckDuckGo", async () => {
    settings["serp.searxng_url"] = "http://localhost:8888";
    const f = reply(SEARX);
    vi.stubGlobal("fetch", f);
    expect(await searchWeb("x")).toHaveLength(2);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("throws, never an empty list, when nothing could search", async () => {
    vi.stubGlobal("fetch", reply("<p>nope</p>", 503));
    await expect(searchWeb("x")).rejects.toBeInstanceOf(SearchUnavailableError);
  });
});
