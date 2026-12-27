import { readFileSync } from "node:fs";
import { join } from "node:path";

let cached: string | null | undefined;

/**
 * The version in package.json, or null when it cannot be read.
 *
 * The sidebar said "v0.2" for months after 0.10 shipped because the
 * number was typed into the component. Read once per process: the file
 * only changes when an update restarts the app.
 */
export function appVersion(): string | null {
  if (cached !== undefined) return cached;
  try {
    const pkg = JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8"));
    cached = typeof pkg.version === "string" ? pkg.version : null;
  } catch {
    cached = null;
  }
  return cached ?? null;
}
