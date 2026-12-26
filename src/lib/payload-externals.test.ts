/**
 * v0.10.3 for macOS and Linux shipped without a database driver: the
 * compiled server asks for `better-sqlite3-<hash>`, which existed only as
 * a symlink, and the zip writer dropped symlinks in silence (issue #71).
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { materializeExternals, unresolvedExternals } from "../../scripts/payload-externals.mjs";
import { writeZip } from "../../scripts/zip-write.mjs";

const H = "-cf218e5bd1d5f04c";
let root: string;
let out: string;
let aliasDir: string;

const pkg = (dir: string, name: string, body: string) => {
  mkdirSync(join(dir, name), { recursive: true });
  writeFileSync(join(dir, name, "package.json"), JSON.stringify({ name, main: "index.js" }));
  writeFileSync(join(dir, name, "index.js"), body);
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "externals-"));
  out = join(root, "payload");
  aliasDir = join(root, "aliases");
  pkg(join(out, "node_modules"), "better-sqlite3", "module.exports = require('bindings') + '-db';");
  pkg(join(out, "node_modules"), "bindings", "module.exports = 'native';");
  pkg(join(out, "node_modules"), "@resvg/resvg-js", "module.exports = 'svg';");
  mkdirSync(join(out, ".next/server/chunks"), { recursive: true });
  writeFileSync(
    join(out, ".next/server/chunks/a.js"),
    `e.x("better-sqlite3${H}",()=>require("better-sqlite3${H}"));require("@resvg/resvg-js${H}");import("google-ads-api${H}")`,
  );
  for (const n of [`better-sqlite3${H}`, `@resvg/resvg-js${H}`, `google-ads-api${H}`]) {
    mkdirSync(join(aliasDir, n), { recursive: true });
  }
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("materializeExternals", () => {
  it("is needed: without it the server's own names do not resolve", () => {
    expect(unresolvedExternals(out).sort()).toEqual([
      `@resvg/resvg-js${H}`,
      `better-sqlite3${H}`,
      `google-ads-api${H}`,
    ]);
  });

  it("makes every alias load, dependencies included", () => {
    materializeExternals({ aliasDir, outDir: out });
    expect(unresolvedExternals(out)).toEqual([]);
    const req = createRequire(join(out, ".next/server/chunks/a.js"));
    expect(req(`better-sqlite3${H}`)).toBe("native-db");
    expect(req(`@resvg/resvg-js${H}`)).toBe("svg");
  });

  it("forwards the left-out Ads package, so installing it later works", () => {
    materializeExternals({ aliasDir, outDir: out });
    const req = createRequire(join(out, ".next/server/chunks/a.js"));
    expect(() => req(`google-ads-api${H}`)).toThrow(/google-ads-api/);
    pkg(join(out, "node_modules"), "google-ads-api", "module.exports = 'ads';");
    expect(createRequire(join(out, "x.js"))(join(out, `.next/node_modules/google-ads-api${H}`))).toBe("ads");
  });

  it("refuses when the real package is not there to copy", () => {
    rmSync(join(out, "node_modules/better-sqlite3"), { recursive: true });
    expect(() => materializeExternals({ aliasDir, outDir: out })).toThrow(/better-sqlite3/);
  });
});

describe("writeZip", () => {
  it("refuses a symlink instead of leaving it out", async () => {
    const dir = join(root, "z");
    mkdirSync(join(dir, "real"), { recursive: true });
    symlinkSync(join(dir, "real"), join(dir, "link"), "junction");
    await expect(writeZip(dir, join(root, "o.zip"))).rejects.toThrow(/symbolic link/);
  });
});

describe("install-prebuilt.sh", () => {
  it("runs the migration from where the payload puts it, and stops if it fails", () => {
    const sh = readFileSync("install-prebuilt.sh", "utf8");
    const build = readFileSync("scripts/build-payload.mjs", "utf8");
    expect(build).toContain('to: "scripts/migrate.cjs"');
    expect(sh).toContain("node scripts/migrate.cjs");
    expect(sh).not.toMatch(/migrate\.cjs[^\n]*\|\| true/);
  });
});
