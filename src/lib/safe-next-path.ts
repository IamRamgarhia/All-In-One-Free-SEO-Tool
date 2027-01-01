/**
 * Where to go after signing in, taken from `?next=`.
 *
 * Anyone can write that link, so only a path inside this app is
 * followed. A full address would let a link to the real login page end
 * on a copy of it somewhere else, right after a successful sign-in.
 *
 * Parsed rather than matched: browsers read `//host`, `/\host` and a
 * slash followed by a tab as another site too.
 */
export function safeNextPath(next: string | null): string {
  if (!next?.startsWith("/")) return "/";
  const base = "http://app.invalid";
  try {
    const url = new URL(next, base);
    if (url.origin !== base || url.pathname.startsWith("//")) return "/";
    return next;
  } catch {
    return "/";
  }
}
