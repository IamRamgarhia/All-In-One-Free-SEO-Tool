import { decodeEntities } from "../html-text";

/** Search APIs mark the matched words with <strong>. Null when empty. */
export function plainText(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = decodeEntities(v.replace(/<\/?[a-z][^>]*>/gi, "")).trim();
  return s || null;
}
