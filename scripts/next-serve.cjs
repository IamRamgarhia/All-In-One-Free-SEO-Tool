#!/usr/bin/env node
/**
 * Run `next start` or `next dev` on this computer only.
 *
 * Next ignores the HOSTNAME variable the launchers set (only the
 * standalone server.js reads it) and listens on every network interface.
 * So the app, which has no password by default, was open to the whole
 * network while the launcher said it was not. The address has to be
 * passed as -H.
 *
 * SEO_BIND_HOST=0.0.0.0, in the environment or .env.local, opens it up.
 */
const { spawn } = require("node:child_process");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

const ROOT = join(__dirname, "..");

function fromEnvFile() {
  try {
    const text = readFileSync(join(ROOT, ".env.local"), "utf8");
    return text.match(/^\s*SEO_BIND_HOST\s*=\s*["']?([^\s"'#]+)/m)?.[1];
  } catch {
    return undefined;
  }
}

const [mode, ...rest] = process.argv.slice(2);
const host = process.env.SEO_BIND_HOST || fromEnvFile() || "127.0.0.1";
const child = spawn(
  process.execPath,
  [require.resolve("next/dist/bin/next"), mode, "-H", host, ...rest],
  { cwd: ROOT, stdio: "inherit" },
);
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
child.on("exit", (code) => process.exit(code ?? 1));
