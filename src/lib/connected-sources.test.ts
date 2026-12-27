import { beforeEach, describe, expect, it, vi } from "vitest";

const settings: Record<string, unknown> = {};
const gsc = vi.hoisted(() => vi.fn());
vi.mock("./settings-store", () => ({
  getSetting: async (k: string) => settings[k] ?? null,
}));
vi.mock("./google-oauth", () => ({ listGscProperties: gsc }));

import { getConnectedSources } from "./connected-sources";

beforeEach(() => {
  for (const k of Object.keys(settings)) delete settings[k];
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  for (const k of ["SEARXNG_URL", "BRAVE_SEARCH_API_KEY", "PAGESPEED_API_KEY"]) vi.stubEnv(k, "");
});

describe("connected sources", () => {
  it("does not count a Google account that has no sites", async () => {
    settings["google.refresh_token"] = "no-sites";
    gsc.mockResolvedValue([]);
    expect((await getConnectedSources()).accounts).not.toContain("gsc");
    settings["google.refresh_token"] = "with-sites";
    gsc.mockResolvedValue([{ siteUrl: "sc-domain:a.example" }]);
    const r = await getConnectedSources();
    expect(r.accounts).toContain("gsc");
    // Search Console can answer a rank check and nothing else about a SERP.
    expect(r.search).toEqual(["ranks"]);
  });

  it("does not count a SearXNG that is set up but not running", async () => {
    settings["serp.searxng_url"] = "http://down.example:8080";
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("refused"); }));
    expect((await getConnectedSources()).search).toEqual([]);
    settings["serp.searxng_url"] = "http://up.example:8080";
    vi.stubGlobal("fetch", vi.fn(async () => new Response("OK")));
    expect((await getConnectedSources()).search).toEqual(["results", "ranks"]);
  });

  it("counts your own Chrome for everything", async () => {
    settings["browser.cdp_url"] = "http://127.0.0.1:9222";
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}")));
    expect((await getConnectedSources()).search).toEqual(["google-page", "results", "ranks"]);
  });
});
