"use client";

import { useCallback, useEffect, useRef, useState } from "react";

function read<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/** State persisted in localStorage. Hydrates on mount (so SSR and the
 *  first client render match the initial value); writes from there on.
 *  Returns the same shape as `useState`. */
export function useLocalStorageState<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(initial);
  // `hydrated` is state, not a ref, so the write effect doesn't see
  // the flag flip in the same commit phase and clobber the stored
  // value with `initial`. It only fires writes after the read effect
  // has propagated through a re-render.
  const [hydrated, setHydrated] = useState(false);
  const initialRef = useRef(initial);

  useEffect(() => {
    setValue(read(key, initialRef.current));
    setHydrated(true);
  }, [key]);

  useEffect(() => {
    if (!hydrated || typeof window === "undefined") return;
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // quota exceeded / disabled storage - silent
    }
  }, [hydrated, key, value]);

  const update = useCallback((next: T | ((prev: T) => T)) => {
    setValue((prev) =>
      typeof next === "function" ? (next as (p: T) => T)(prev) : next,
    );
  }, []);

  return [value, update] as const;
}
