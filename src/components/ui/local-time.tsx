"use client";

import { useHydrated } from "@/components/use-hydrated";

/**
 * A date in the reader's own format and time zone.
 *
 * `date.toLocaleString()` in a client component runs twice, once in Node
 * and once in the browser, and the two rarely agree on locale or zone.
 * This prints a fixed UTC form for the first render, then the local one.
 *
 * Plain text rather than a <time> element, so it also works inside an
 * <option>.
 */
export function LocalTime({
  value,
  dateOnly = false,
}: {
  value: Date | string | number;
  dateOnly?: boolean;
}) {
  const hydrated = useHydrated();
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  if (!hydrated) {
    const iso = date.toISOString();
    return dateOnly ? iso.slice(0, 10) : iso.slice(0, 16).replace("T", " ");
  }
  return dateOnly
    ? date.toLocaleDateString()
    : date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}
