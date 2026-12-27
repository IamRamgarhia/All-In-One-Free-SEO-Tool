import { describe, expect, it } from "vitest";
import { feedbackUrl, screenOf } from "./feedback";
import { REPO_NEW_ISSUE_URL } from "./repo";

const base = { kind: "idea" as const, title: "Dark reports", version: "0.10.4", path: "/reports" };

describe("feedback", () => {
  it("fills in GitHub's own form", () => {
    const { url, shortened } = feedbackUrl({ ...base, details: "Please & thank you #1" });
    expect(url.startsWith(`${REPO_NEW_ISSUE_URL}?`)).toBe(true);
    const q = new URL(url).searchParams;
    expect(q.get("title")).toBe("[Idea] Dark reports");
    expect(q.get("body")).toBe("Please & thank you #1\n\n---\nApp version: 0.10.4\nScreen: /reports");
    expect(shortened).toBe(false);
  });

  it("never puts a client, a token or a search in a public message", () => {
    expect(screenOf("/clients/42/audits?q=acme#x")).toBe("/clients/…/audits");
    expect(screenOf("/portal/Xk29fjA0")).toBe("/portal/…");
    expect(screenOf("/domains/acme.com")).toBe("/domains/…");
    expect(screenOf("/tools/llms-txt")).toBe("/tools/llms-txt");
    expect(screenOf("/")).toBe("/");
  });

  it("keeps a long message inside what GitHub accepts, in any script", () => {
    for (const details of ["a".repeat(20_000), "हिन्दी ".repeat(3000), "😀".repeat(3000)]) {
      const { url, shortened } = feedbackUrl({ ...base, details });
      expect(shortened).toBe(true);
      expect(url.length).toBeLessThanOrEqual(7_500);
      expect(new URL(url).searchParams.get("body")).toContain("App version: 0.10.4");
    }
  });
});
