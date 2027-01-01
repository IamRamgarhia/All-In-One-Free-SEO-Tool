/**
 * The `state` that travels to Google and back with a sign-in.
 *
 * It says what is being connected, and proves that the answer belongs to a
 * sign-in this person started here. Without that, a link made by somebody
 * else could connect their Google account to this workspace. Signed rather
 * than kept in a cookie, so it does not matter that the window opened by
 * the app and the one Google returns to may not share one.
 */

import { currentUserId } from "./auth";
import { timingSafeEqual } from "./secure-compare";
import { ensureSessionSecret } from "./session-secret";
import { hmac } from "./session-token";

export type GoogleSignIn = { popup: boolean; clientId: number | null; ads: boolean };

/** Long enough to create a Google account on the way. */
const MAX_AGE_MS = 60 * 60 * 1000;

/** Named, so that no other value signed with the same secret fits here. */
const sign = (payload: string) => hmac(ensureSessionSecret(), `google-sign-in|${payload}`);

export async function signInState(what: GoogleSignIn): Promise<string> {
  const payload = [
    what.popup ? "popup" : "page",
    what.clientId ?? "workspace",
    what.ads ? "ads" : "search",
    (await currentUserId()) ?? "nobody",
    Date.now() + MAX_AGE_MS,
  ].join("|");
  return `${payload}|${await sign(payload)}`;
}

/** What was signed in for, or null when this person did not start it. */
export async function readSignInState(state: string): Promise<GoogleSignIn | null> {
  const cut = state.lastIndexOf("|");
  const payload = state.slice(0, Math.max(cut, 0));
  if (!timingSafeEqual(state.slice(cut + 1), await sign(payload))) return null;
  const [view, client, kind, user, expiresAt] = payload.split("|");
  if (Number(expiresAt) < Date.now()) return null;
  if (user !== String((await currentUserId()) ?? "nobody")) return null;
  return {
    popup: view === "popup",
    clientId: client === "workspace" ? null : Number(client),
    ads: kind === "ads",
  };
}
