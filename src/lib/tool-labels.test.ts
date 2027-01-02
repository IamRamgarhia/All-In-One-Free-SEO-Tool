import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { TOOL_LABELS } from "./tool-runs";

it("has a name for every tool whose runs are saved", () => {
  // Without one, the run history shows the id.
  const ids = readdirSync("src", { recursive: true, encoding: "utf8" })
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f))
    .map((f) => readFileSync(`src/${f}`, "utf8"))
    .flatMap((src) => [...src.matchAll(/\b(?:save|record)ToolRun\(\{\s*toolId: "([^"]+)"/g)])
    .map((m) => m[1]);
  expect(ids.length).toBeGreaterThan(60);
  expect([...new Set(ids)].filter((id) => !(id in TOOL_LABELS)).sort()).toEqual([]);
});
