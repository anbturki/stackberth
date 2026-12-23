"use client";
import { useEffect, useState } from "react";

export const COPY_STATES = ["idle", "copied", "failed"] as const;
export type CopyState = (typeof COPY_STATES)[number];

const RESET_AFTER_MS = 2000;

export function useCopy(text: string) {
  const [state, setState] = useState<CopyState>("idle");

  useEffect(() => {
    if (state === "idle") return;
    const timer = setTimeout(() => setState("idle"), RESET_AFTER_MS);
    return () => clearTimeout(timer);
  }, [state]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("failed");
    }
  };

  return { state, copy };
}
