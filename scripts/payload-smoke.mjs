/**
 * Start the packaged app the way a user does, and read a page.
 *
 *   node scripts/payload-smoke.mjs <payload dir | prebuilt .zip>
 *
 * v0.10.3 passed every packaging check and could not open its database
 * (issue #71): the checks looked at the folder before it was zipped, and
 * `/api/v1/health` answers ok without a database. So this takes the
 * finished archive, unpacks it somewhere else, runs the migration, starts
 * the server and requires a page that reads the database.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { extractZip } from "./zip-read.mjs";

const input = process.argv[2];
if (!input || !existsSync(input)) {
  console.error("usage: node scripts/payload-smoke.mjs <payload dir | prebuilt .zip>");
  process.exit(2);
}

const work = mkdtempSync(join(tmpdir(), "seo-payload-"));
let app = resolve(input);
if (statSync(app).isFile()) {
  const dest = join(work, "app");
  extractZip(readFileSync(app), dest);
  app = dest;
}

const port = await new Promise((res, rej) => {
  const s = createServer();
  s.once("error", rej);
  s.listen(0, "127.0.0.1", () => {
    const p = s.address().port;
    s.close(() => res(p));
  });
});

const env = {
  ...process.env,
  NODE_ENV: "production",
  PORT: String(port),
  HOSTNAME: "127.0.0.1",
  SEO_BIND_ADDR: "127.0.0.1",
  SEO_DATA_DIR: work,
  SEO_DB_PATH: join(work, "data.db"),
};
delete env.APP_PASSWORD;

let log = "";
let child = null;
let failure = null;
try {
  const migrated = spawnSync(process.execPath, ["scripts/migrate.cjs"], {
    cwd: app,
    env,
    encoding: "utf8",
  });
  if (migrated.status !== 0) {
    throw new Error(`migration failed:\n${migrated.stdout}\n${migrated.stderr}`);
  }

  child = spawn(process.execPath, ["server.js"], { cwd: app, env });
  child.stdout.on("data", (d) => (log += d));
  child.stderr.on("data", (d) => (log += d));

  let up = false;
  for (let i = 0; i < 60 && !up && child.exitCode === null; i++) {
    up = await fetch(`http://127.0.0.1:${port}/api/v1/health`).then((r) => r.ok, () => false);
    if (!up) await new Promise((r) => setTimeout(r, 500));
  }
  if (!up) throw new Error("the server never answered");

  for (const path of ["/clients", "/settings", "/tools"]) {
    const res = await fetch(`http://127.0.0.1:${port}${path}`);
    const html = await res.text();
    if (res.status !== 200) throw new Error(`${path} answered ${res.status}`);
    if (!/<h1/i.test(html)) throw new Error(`${path} rendered no heading`);
    console.log(`  ${path} ok`);
  }
  if (/Failed to load external module|Cannot find module|scheduler failed to start/.test(log)) {
    throw new Error("the server started but logged a missing module");
  }
  console.log("  the packaged app starts and reads its database");
} catch (err) {
  failure = err;
} finally {
  if (child && child.exitCode === null) {
    const gone = new Promise((r) => child.once("exit", r));
    child.kill();
    await gone;
  }
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

if (failure) {
  console.error(`\n  x ${failure.message}\n\n${log.slice(-4000)}`);
  process.exit(1);
}
