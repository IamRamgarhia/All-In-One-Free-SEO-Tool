/** Which listing the nightly review check reads, without accounts. */

import { beforeEach, expect, it, vi } from "vitest";
import { db } from "@/db/client";
import { clients, toolRuns } from "@/db/schema";

const google = vi.hoisted(() => ({ access: true, listings: [] as { name: string; websiteUri: string | null }[] }));
vi.mock("./gbp-api", async (original) => ({
  ...(await original<object>()),
  listGbpAccounts: async () => {
    if (!google.access) throw new GbpScopeMissingError();
    return [{ name: "accounts/1" }];
  },
  listGbpLocations: async () => google.listings.map((l) => ({ ...l, title: l.name })),
  listGbpReviews: async () => [],
  fetchGbpLocationSummary: async () => null,
}));
const { GbpScopeMissingError } = await import("./gbp-api");
const { tickGbpMonitor } = await import("./gbp-monitor");
const { runHealthChecks } = await import("./install-health");
const { openToolFindings, recordToolRun } = await import("./tool-findings");
const { eq } = await import("drizzle-orm");

const add = (name: string, url = `https://www.${name}.example/`) =>
  db
    .insert(clients)
    .values({ name, url, gbpUrl: "https://maps.example" })
    .returning()
    .get().id;
const filed = async () => {
  await tickGbpMonitor();
  return Object.fromEntries(
    db.select().from(toolRuns).all().map((r) => [r.clientId, r.inputJson?.locationName]),
  );
};
const notices = async () =>
  (await runHealthChecks()).filter((i) => i.id.startsWith("gbp_listing_")).map((i) => i.clientId);

beforeEach(() => {
  db.delete(clients).run();
  db.delete(toolRuns).run();
  google.access = true;
});

it("keeps checking the only client of the only listing", async () => {
  google.listings = [{ name: "only", websiteUri: null }];
  const id = add("a");
  expect(await filed()).toEqual({ [id]: "only" });
  expect(await notices()).toEqual([]);
});

it("finds each client's listing by its website, and says which it could not place", async () => {
  google.listings = [
    { name: "ofB", websiteUri: "http://b.example/contact" },
    { name: "ofA", websiteUri: "https://a.example" },
    { name: "twice1", websiteUri: "https://c.example" },
    { name: "twice2", websiteUri: "https://c.example" },
  ];
  const [a, b, c, d] = ["a", "b", "c", "d"].map((n) => add(n));
  expect(await filed()).toEqual({ [a]: "ofA", [b]: "ofB" });
  expect(await notices()).toEqual([c, d]);

  db.update(clients).set({ gbpLocationName: "twice2" }).where(eq(clients.id, c)).run();
  expect(await notices()).toEqual([d]);
});

it("gives no listing to two clients, and none to a client with another site", async () => {
  google.listings = [
    { name: "shop1", websiteUri: "https://shops.example/one" },
    { name: "page", websiteUri: "https://platform.example/other" },
    { name: "same", websiteUri: "https://same.example" },
  ];
  const one = add("one", "https://shops.example/one/");
  add("two", "https://shops.example/two");
  add("platform", "https://platform.example/mine");
  add("same1", "https://same.example");
  add("same2", "https://same.example/");
  expect(await filed()).toEqual({ [one]: "shop1" });

  db.delete(clients).run();
  db.delete(toolRuns).run();
  google.listings = [{ name: "only", websiteUri: "https://other.example" }];
  const id = add("a");
  expect(await filed()).toEqual({});
  expect(await notices()).toEqual([id]);
});

it("asks nobody to choose when Google gives no access or has no listings", async () => {
  add("a");
  google.listings = [];
  expect(await tickGbpMonitor()).toMatchObject([{ ok: true }]);
  google.access = false;
  expect(await tickGbpMonitor()).toMatchObject([{ ok: false, needsScope: true }]);
  expect(await notices()).toEqual([]);
});

it("sets aside what was found on a listing that may not be the client's", async () => {
  const clientId = add("a");
  await recordToolRun({
    toolId: "gbp", label: "l", clientId, result: {},
    findings: [{ signature: "s", title: "3 negative reviews", severity: "high" }],
  });
  expect(await openToolFindings(clientId)).toHaveLength(1);
  google.listings = [{ name: "x", websiteUri: "https://x.example" }];
  await tickGbpMonitor();
  await tickGbpMonitor();
  expect(await openToolFindings(clientId)).toEqual([]);
  // Once, not at every check.
  expect(db.select().from(toolRuns).all()).toHaveLength(2);
});
