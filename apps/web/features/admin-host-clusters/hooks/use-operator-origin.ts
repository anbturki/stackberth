"use client";

import { useEffect, useState } from "react";

// The box about to run install.sh/join.sh needs a URL it can actually reach
// from the public internet, not whatever host the operator's browser is on
// (could be localhost in dev). Server-pinned env wins; window.location is the
// production-shape fallback.
const PUBLIC_ORIGIN = process.env.NEXT_PUBLIC_STACKBERTH_PUBLIC_ORIGIN;

export function useOperatorOrigin(): string | null {
  const [origin, setOrigin] = useState<string | null>(PUBLIC_ORIGIN ?? null);
  useEffect(() => {
    if (PUBLIC_ORIGIN) return;
    setOrigin(window.location.origin);
  }, []);
  return origin;
}
