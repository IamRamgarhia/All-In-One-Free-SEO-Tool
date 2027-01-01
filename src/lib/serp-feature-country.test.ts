import { expect, it, vi } from "vitest";
import { db } from "@/db/client";
import { activityLog } from "@/db/schema";

let hasSnippet = true;
vi.mock("./serp-scanner", () => ({
  scanSerp: async () => ({
    ok: true,
    topResults: [],
    aiOverviewPresent: false,
    aiOverviewSources: [],
    paaQuestions: [],
    featuredSnippet: hasSnippet ? { url: "https://a.example", text: "t" } : null,
  }),
}));

const { captureSerpSnapshot } = await import("./serp-feature-tracker");
const shifts = () => db.select().from(activityLog).all().filter((a) => a.kind === "rank.changed").length;

it("compares a results page only with one for the same country and site", async () => {
  // Another country, or another client with the keyword, is not a change.
  await captureSerpSnapshot({ query: "q", country: "US" });
  hasSnippet = false;
  await captureSerpSnapshot({ query: "q", country: "RO" });
  expect(shifts()).toBe(0);
  await captureSerpSnapshot({ query: "q", country: "US", ourDomain: "b.example" });
  expect(shifts()).toBe(0);
  await captureSerpSnapshot({ query: "q", country: "US" });
  expect(shifts()).toBe(1);
});
