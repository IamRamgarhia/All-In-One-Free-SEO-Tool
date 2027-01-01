import { ensureSessionSecret } from "./session-secret";
import { hmac } from "./session-token";

/**
 * The shared-password cookie: HMAC of APP_PASSWORD, keyed with this
 * install's session secret.
 *
 * It used to be a plain SHA-256 of the password. Anyone could compute
 * that for a guess and try it as a cookie on any page, which skipped the
 * limit on failed sign-ins. With the secret in it, the only way to test
 * a guess is the login route, and a leaked cookie cannot be used to work
 * the password out.
 *
 * Lives outside proxy.ts so the login route can import it without
 * importing the request gate itself.
 */
export async function expectedToken(password: string): Promise<string> {
  return hmac(ensureSessionSecret(), `app-password.v2.${password}`);
}
