"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback } from "react";

interface UseUrlStateOptions<T extends string> {
  /** Query-string key, e.g. ``"tab"`` -> ``?tab=logs``. */
  param: string;
  /** Value returned when the param is absent or fails validation. */
  defaultValue: T;
  /**
   * Allowlist. If provided, any param value not in this list falls back
   * to ``defaultValue``. Omit to accept any non-empty string.
   */
  values?: readonly T[];
}

/**
 * Generic ``[value, setValue]`` bound to a single URL query parameter.
 *
 * Writes use ``router.replace`` (no history entry per change) with
 * ``scroll: false`` so the page doesn't jump. Other params on the URL
 * are preserved, so callers can compose multiple ``useUrlState`` hooks
 * on the same page without clobbering each other.
 *
 * Typical use is a typed tab/segment selector:
 *
 * ```ts
 * const [tab, setTab] = useUrlState<"a" | "b">({
 *   param: "tab",
 *   defaultValue: "a",
 *   values: ["a", "b"],
 * });
 * ```
 */
export function useUrlState<T extends string>(
  opts: UseUrlStateOptions<T>,
): [T, (next: T) => void] {
  const { param, defaultValue, values } = opts;
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const raw = searchParams.get(param);
  const isValid =
    raw !== null &&
    raw !== "" &&
    (!values || (values as readonly string[]).includes(raw));
  const value: T = isValid ? (raw as T) : defaultValue;

  const setValue = useCallback(
    (next: T) => {
      const params = new URLSearchParams(searchParams.toString());
      params.set(param, next);
      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    },
    [router, pathname, searchParams, param],
  );

  return [value, setValue];
}
