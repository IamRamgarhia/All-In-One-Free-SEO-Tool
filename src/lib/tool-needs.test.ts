import { describe, expect, it } from "vitest";
import { buildClientToolGroups, NEEDS_ACCOUNT_LABEL } from "@/app/clients/[id]/client-tools-launcher";
import { NAV_ITEMS } from "@/components/shell/nav-items";
import { TOOLS } from "./tool-registry";
import {
  ACCOUNTS,
  NO_SOURCES,
  TOOLS_WITH_NEEDS,
  isHiddenSearchTool,
  missingAccount,
  type AccountId,
} from "./tool-needs";

const ALL = {
  accounts: Object.keys(ACCOUNTS) as AccountId[],
  search: ["results", "google-page", "ranks"] as const,
};

describe("tool needs", () => {
  it("only names pages the app lists", () => {
    // A typo here hides nothing and says nothing.
    const listed = new Set([...TOOLS, ...NAV_ITEMS].map((t) => t.href));
    expect(TOOLS_WITH_NEEDS.filter((h) => !listed.has(h))).toEqual([]);
  });

  it("holds back nothing once everything is connected", () => {
    for (const h of TOOLS_WITH_NEEDS) {
      expect(missingAccount(h, ALL)).toBeNull();
      expect(isHiddenSearchTool(h, ALL)).toBe(false);
    }
  });

  it("reads the route through a query and a hash", () => {
    expect(missingAccount("/tools/traffic-drop?clientId=3#x", NO_SOURCES)).toBe("gsc");
    expect(isHiddenSearchTool("/tools/rank-where?url=a", NO_SOURCES)).toBe(true);
  });

  it("does not let a list of pages stand in for Google's own page", () => {
    // SearXNG answers "who ranks", never "is there an AI Overview".
    const searxng = { accounts: [], search: ["results", "ranks"] as const };
    expect(isHiddenSearchTool("/tools/rank-where", searxng)).toBe(false);
    expect(isHiddenSearchTool("/brand-serp", searxng)).toBe(true);
  });

  it("leaves a tool with no needs alone", () => {
    expect(missingAccount("/tools/robots", NO_SOURCES)).toBeNull();
    expect(isHiddenSearchTool("/tools/robots", NO_SOURCES)).toBe(false);
  });
});

describe("the client rail", () => {
  const client = {
    id: 42,
    url: "https://example.com",
    gscProperty: null,
    gbpUrl: null,
    ga4PropertyId: null,
    wpEndpoint: null,
  };

  it("leaves out search tools and puts account tools last", () => {
    const groups = buildClientToolGroups(client, NO_SOURCES);
    const hrefs = groups.flatMap((g) => g.tools.map((t) => t.href));
    expect(hrefs.some((h) => h.startsWith("/tools/serp-features"))).toBe(false);
    const last = groups.at(-1)!;
    expect(last.label).toBe(NEEDS_ACCOUNT_LABEL);
    expect(last.tools.some((t) => t.href.startsWith("/tools/traffic-drop"))).toBe(true);
    // Moved, not copied.
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it("has no such group for a client with everything connected", () => {
    const connected = { ...client, gscProperty: "sc-domain:example.com", gbpUrl: "x", ga4PropertyId: "1", wpEndpoint: "x" };
    const labels = buildClientToolGroups(connected, ALL).map((g) => g.label);
    expect(labels).not.toContain(NEEDS_ACCOUNT_LABEL);
  });
});
