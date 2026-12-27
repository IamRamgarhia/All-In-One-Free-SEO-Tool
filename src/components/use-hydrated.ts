"use client";

import { useSyncExternalStore } from "react";

const subscribeNever = () => () => {};

/**
 * False on the server and for the first browser render, true after.
 *
 * For anything only the browser knows: its address, its time zone, which
 * operating system it runs on. `typeof window === "undefined"` looks like
 * the same check and is not: it is already false during the browser's
 * first render, so that render disagrees with the server's HTML and React
 * throws the page away and rebuilds it (#418).
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  );
}
