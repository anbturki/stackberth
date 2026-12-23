"use client";

import { useEffect, useState } from "react";

/**
 * SSR-safe `window.matchMedia` hook. Returns `false` on the server +
 * first client render, then updates after mount so we avoid hydration
 * mismatches.
 */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(false);

  useEffect(() => {
    const mql = window.matchMedia(query);
    const update = () => setMatches(mql.matches);
    update();
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, [query]);

  return matches;
}

/** Below the `lg` Tailwind breakpoint (1024px). Use for "inline side
 *  panel vs overlay drawer" decisions. */
export function useIsNarrow() {
  return useMediaQuery("(max-width: 1023px)");
}
