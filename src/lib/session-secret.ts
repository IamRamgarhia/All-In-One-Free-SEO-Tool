/**
 * The HMAC secret that signs session cookies and the shared-password
 * cookie.
 *
 * Node runtime only — it touches the filesystem. `instrumentation.ts`
 * calls `ensureSessionSecret()` at boot, before the first request is
 * served, which also puts it in `process.env.SEO_SESSION_SECRET`.
 *
 * Resolution mirrors the encryption key in crypto.ts, for the same
 * reason: a self-hosted user should not have to generate and manage a
 * secret by hand, but an operator who wants explicit control must be
 * able to take it.
 *
 *   1. SEO_SESSION_SECRET — explicit, for Docker / managed deploys
 *   2. .seo-session-secret in the data folder — auto-generated once
 *   3. a random one for this process — when the data folder cannot be
 *      written. Never derived from APP_PASSWORD: a secret anyone can
 *      compute from a guessed password would let them test guesses
 *      without going through the login route.
 *
 * Losing the secret logs everyone out and nothing else. It is not the
 * encryption key: no stored data becomes unreadable. Back it up if you
 * care about session continuity across reinstalls; otherwise don't.
 */

import crypto from "node:crypto";
import { existsSync, readFileSync, writeFileSync, chmodSync, mkdirSync } from "node:fs";
import path from "node:path";
import { dataDir, dataFile } from "./data-dir";

const SECRET_FILE = dataFile(".seo-session-secret");

let cached: string | null = null;

/** In dev, Next drops variables set at runtime when an .env file changes. */
function remember(secret: string): string {
  cached = secret;
  process.env.SEO_SESSION_SECRET = secret;
  return secret;
}

/**
 * Returns the secret, generating and persisting one on first call.
 * Safe to call repeatedly.
 */
export function ensureSessionSecret(): string {
  if (cached) return remember(cached);

  const fromEnv = process.env.SEO_SESSION_SECRET?.trim();
  if (fromEnv) return remember(fromEnv);

  try {
    if (existsSync(SECRET_FILE)) {
      const stored = readFileSync(SECRET_FILE, "utf8").trim();
      if (stored.length >= 32) return remember(stored);
    }

    const generated = crypto.randomBytes(32).toString("base64url");
    mkdirSync(dataDir(), { recursive: true });
    writeFileSync(path.join(dataDir(), ".seo-session-secret"), generated, {
      mode: 0o600,
    });
    try {
      chmodSync(path.join(dataDir(), ".seo-session-secret"), 0o600);
    } catch {
      // Windows may not honour chmod — not fatal.
    }
    return remember(generated);
  } catch {
    // Read-only filesystem, or a container without a writable data
    // volume. Use a random secret for this process: everyone is logged
    // out on restart, but nothing is insecure and nothing crashes.
    console.warn(
      "[auth] could not persist a session secret; sessions will not survive a restart",
    );
    return remember(crypto.randomBytes(32).toString("base64url"));
  }
}
