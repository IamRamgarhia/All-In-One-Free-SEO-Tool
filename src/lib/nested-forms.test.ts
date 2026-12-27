import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { expect, it } from "vitest";

/**
 * HTML has no form inside a form. The browser drops the inner one, so
 * until the page has loaded its button submits the outer form: "Remove"
 * on a report schedule saved it, "Clear all" on the email settings saved
 * them. Put a second action on the button with `formAction` instead.
 */
it("no component puts a form inside a form", () => {
  const bad: string[] = [];
  const files = execFileSync("git", ["ls-files", "src"], { encoding: "utf8" })
    .split("\n")
    .filter((f) => f.endsWith(".tsx") && fs.existsSync(f));
  for (const file of files) {
    const text = fs
      .readFileSync(file, "utf8")
      .replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
    let depth = 0;
    for (const m of text.matchAll(/<(\/?)form\b/g)) {
      depth += m[1] ? -1 : 1;
      if (depth > 1) bad.push(file);
    }
  }
  expect(files.length).toBeGreaterThan(300);
  expect(bad).toEqual([]);
});
