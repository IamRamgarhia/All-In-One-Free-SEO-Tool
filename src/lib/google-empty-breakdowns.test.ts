import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const gsc = vi.hoisted(() => vi.fn());
const ga4 = vi.hoisted(() => vi.fn());
vi.mock("./google-oauth", () => ({
  fetchGscPerformance: gsc,
  fetchGa4OrganicOverview: ga4,
}));

import { GscKeywordsPanel } from "@/app/clients/[id]/gsc-keywords-panel";
import { OrganicTrafficPanel } from "@/app/clients/[id]/organic-traffic-panel";

const keywords = async () =>
  renderToStaticMarkup(await GscKeywordsPanel({ siteUrl: "https://example.com" }));
const traffic = async () =>
  renderToStaticMarkup(await OrganicTrafficPanel({ propertyId: "1" }));

beforeEach(() => {
  gsc.mockReset();
  ga4.mockReset();
});

/** "Nothing", "Google would not say" and "we could not ask" are three answers. */
describe("Google panels with no breakdown rows", () => {
  it("shows the property totals when Google lists no keywords", async () => {
    gsc.mockImplementation(async (o: { dimensions?: string[] }) =>
      o.dimensions?.length
        ? []
        : [{ keys: [], clicks: 12, impressions: 3400, ctr: 0.01, position: 9 }],
    );
    const html = await keywords();
    expect(html).toContain("3,400 impressions");
    expect(html).toContain("12 clicks");
    expect(html).toContain("no keyword rows");
  });

  it("does not call a failed keyword request empty", async () => {
    gsc.mockRejectedValue(new Error("403"));
    const html = await keywords();
    expect(html).toContain("unavailable");
    expect(html).not.toContain("no keyword rows");
  });

  it("shows sessions from every channel when none came from search", async () => {
    ga4.mockImplementation(async (o: { allChannels?: boolean }) =>
      o.allChannels
        ? [
            { date: "20270101", sessions: 20, users: 10, pageviews: 30 },
            { date: "20270102", sessions: 5, users: 4, pageviews: 6 },
          ]
        : [],
    );
    const html = await traffic();
    expect(html).toContain("0 Organic Search sessions");
    expect(html).toContain("25 sessions across all channels");
  });

  it("does not call a failed traffic request zero", async () => {
    ga4.mockRejectedValue(new Error("403"));
    const html = await traffic();
    expect(html).toContain("unavailable");
    expect(html).not.toContain("0 Organic Search sessions");
  });
});
