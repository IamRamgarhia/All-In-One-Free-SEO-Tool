import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { shouldShip } from "../../scripts/build-release-zip.mjs";

/**
 * The launcher set HOSTNAME=127.0.0.1 and `next start` ignored it, so a
 * passwordless app was open to the whole network.
 */
describe("the app listens on this computer only", () => {
  const { scripts } = JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8"));

  it("every way of starting goes through the script that sets the address", () => {
    for (const name of ["dev", "start", "start:daily"]) {
      expect(scripts[name]).toContain("scripts/next-serve.cjs");
      expect(scripts[name]).not.toMatch(/\bnext (start|dev)\b/);
    }
    expect(shouldShip("scripts/next-serve.cjs")).toBe(true);
  });

  it("passes loopback to Next, and SEO_BIND_HOST when it is set", async () => {
    const { SEO_BIND_HOST: _unused, ...env } = process.env;
    expect(await argsNextGets(env)).toContain("-H 127.0.0.1");
    expect(await argsNextGets({ ...env, SEO_BIND_HOST: "0.0.0.0" })).toContain("-H 0.0.0.0");
  }, 30_000);
});

/** Runs the real script with a stand-in that prints what Next would be given. */
function argsNextGets(env: NodeJS.ProcessEnv): Promise<string> {
  const code = `
    const cp = require("node:child_process");
    cp.spawn = (_cmd, args) => { console.log(args.join(" ")); return { on() {}, kill() {} }; };
    process.argv = [process.argv[0], "next-serve", "start"];
    require(${JSON.stringify(join(process.cwd(), "scripts/next-serve.cjs"))});
  `;
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["-e", code], { env });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.on("error", reject);
    child.on("exit", () => resolve(out));
  });
}
