/**
 * Turbopack's external packages, made real inside a payload.
 *
 * Next compiles `import "better-sqlite3"` (anything listed in
 * serverExternalPackages) to a require of `better-sqlite3-cf218e5bd1d5f04c`
 * and puts a symlink with that name in `.next/node_modules`, pointing at
 * the build machine's own node_modules. The zip writer skipped symlinks,
 * so v0.10.3 for macOS and Linux shipped 68 server chunks asking for a
 * database driver that was not in the archive (issue #71). The build
 * check loaded `better-sqlite3` by its plain name and passed.
 *
 * Each alias becomes a real copy of the package from the payload's own
 * node_modules. Its dependencies still resolve, because Node walks up
 * from `.next/node_modules/<alias>` to the payload's `node_modules`.
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const HASH = /-[0-9a-f]{16}$/;

/** Optional packages the payload leaves out on purpose. */
const LEFT_OUT = new Set(["google-ads-api"]);

/** `better-sqlite3-cf218e5bd1d5f04c` -> `better-sqlite3`. */
export function packageOfAlias(alias) {
  return alias.replace(HASH, "");
}

/** Alias names in a `.next/node_modules`, scoped ones included. */
export function listAliases(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const name of readdirSync(dir)) {
    if (name.startsWith("@")) {
      for (const inner of readdirSync(join(dir, name))) out.push(`${name}/${inner}`);
    } else out.push(name);
  }
  return out.filter((n) => HASH.test(n));
}

export function materializeExternals({ aliasDir, outDir }) {
  const target = join(outDir, ".next", "node_modules");
  const aliases = listAliases(aliasDir);
  rmSync(target, { recursive: true, force: true });

  const made = [];
  for (const alias of aliases) {
    const name = packageOfAlias(alias);
    const dest = join(target, alias);
    if (LEFT_OUT.has(name)) {
      // Forwards to the plain name, so adding the package later works
      // and until then the import fails the way the app already handles.
      mkdirSync(dest, { recursive: true });
      writeFileSync(
        join(dest, "package.json"),
        JSON.stringify({ name: alias, version: "0.0.0", main: "index.js" }),
      );
      writeFileSync(
        join(dest, "index.js"),
        `module.exports = require(${JSON.stringify(name)});\n`,
      );
      made.push({ alias, name, forwarded: true });
      continue;
    }
    const src = join(outDir, "node_modules", name);
    if (!existsSync(src)) {
      throw new Error(`${alias} needs ${name}, which is not in the payload's node_modules.`);
    }
    mkdirSync(dirname(dest), { recursive: true });
    cpSync(src, dest, {
      recursive: true,
      dereference: true,
      // Same files prunePayload() drops from the originals.
      filter: (p) =>
        !/[\\/]\.bin([\\/]|$)/.test(p) && !/\.(js\.map|d\.ts|d\.ts\.map|d\.mts|d\.cts)$/.test(p),
    });
    made.push({ alias, name, forwarded: false });
  }
  return made;
}

/**
 * Hashed package names the compiled server asks for that do not resolve
 * from inside the payload. Read from the chunks rather than from the
 * alias folder, because the folder is the thing that went missing.
 */
export function unresolvedExternals(outDir) {
  const serverDir = join(outDir, ".next", "server");
  const wanted = new Set();
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.name.endsWith(".js")) {
        const src = readFileSync(full, "utf8");
        for (const m of src.matchAll(
          /["'`]((?:@[a-z0-9._-]+\/)?[a-z0-9._-]+-[0-9a-f]{16})(?:\/[^"'`]*)?["'`]/g,
        )) {
          wanted.add(m[1]);
        }
      }
    }
  };
  if (existsSync(serverDir)) walk(serverDir);

  const req = createRequire(join(serverDir, "chunks", "x.js"));
  const isPackage = (alias) => existsSync(join(outDir, "node_modules", packageOfAlias(alias)));
  return [...wanted].filter((alias) => {
    const name = packageOfAlias(alias);
    // A 16-hex suffix can be something else entirely; only names that
    // match an installed or deliberately left-out package count.
    if (!LEFT_OUT.has(name) && !isPackage(alias)) return false;
    try {
      req.resolve(alias);
      return false;
    } catch {
      return true;
    }
  });
}
