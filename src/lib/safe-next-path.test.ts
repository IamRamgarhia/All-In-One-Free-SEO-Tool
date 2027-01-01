import { describe, expect, it } from "vitest";
import { safeNextPath } from "./safe-next-path";

describe("safeNextPath", () => {
  it("keeps a path inside the app", () => {
    expect(safeNextPath("/tasks")).toBe("/tasks");
    expect(safeNextPath("/clients/3?tab=audits#top")).toBe("/clients/3?tab=audits#top");
  });

  it("goes home when there is nowhere to go", () => {
    expect(safeNextPath(null)).toBe("/");
    expect(safeNextPath("")).toBe("/");
  });

  it.each([
    "https://other.example/login",
    "//other.example",
    "/\\other.example",
    "/.//other.example",
    "/\t/other.example",
    "\\\\other.example",
    "javascript:alert(1)",
    "tasks",
  ])("goes home instead of following %j", (next) => {
    expect(safeNextPath(next)).toBe("/");
  });
});
