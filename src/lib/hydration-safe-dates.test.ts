import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Client components render on the server first, then again in the
 * browser, and React rebuilds the page when the two differ. A date in the
 * runtime's own locale nearly always differs, and nothing looks broken,
 * so eleven pages did this unnoticed. `<LocalTime>` is the way to print
 * one.
 */
const clientFiles = execFileSync("git", ["ls-files", "src"], { encoding: "utf8" })
  .split("\n")
  .filter((f) => f.endsWith(".tsx") && fs.existsSync(f))
  .map((file) => ({ file, text: fs.readFileSync(file, "utf8") }))
  .filter(({ text }) => /^\s*["']use client["']/.test(text));

const ALLOWED = new Set([
  "src/components/ui/local-time.tsx",
  // Rendered only from a measurement taken after a click.
  "src/app/tools/perf-budget/page.tsx",
  // The words in a comment.
  "src/app/proposals/manager.tsx",
]);

describe("dates in client components", () => {
  it("finds the client components at all", () => {
    expect(clientFiles.length).toBeGreaterThan(100);
  });

  it("never formats one in the runtime's locale", () => {
    const direct =
      /(?:new Date\([^)]*\)|\b\w*(?:At|Date|Seen|Fetched)\)?\??)\.toLocale(?:Date|Time)?String\((?:\)|undefined)/;
    const bad = clientFiles
      .filter(({ file }) => !ALLOWED.has(file))
      .filter(({ text }) => direct.test(text))
      .map(({ file }) => file);
    expect(bad, `Use <LocalTime value={…} /> in: ${bad.join(", ")}`).toEqual([]);
  });
});
