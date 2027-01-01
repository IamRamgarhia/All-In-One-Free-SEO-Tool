import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("ships the PDF fonts with every kind of install", () => {
  // Nothing imports them, so each packager has to be told.
  expect(readFileSync("next.config.ts", "utf8")).toContain('"./src/lib/fonts/*"');
  expect(readFileSync("scripts/build-payload.mjs", "utf8")).toContain(
    '{ from: "src/lib/fonts", to: "src/lib/fonts", required: true }',
  );
});
