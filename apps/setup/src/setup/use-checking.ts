import { useEffect, useRef, useState } from "react";
import type { Step } from "./steps";

type CheckAction = (signal: AbortSignal) => Promise<void>;

export function useChecking(step: Step) {
  const [isChecking, setIsChecking] = useState(false);
  const current = useRef<AbortController | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: leaving a step stops the check it started
  useEffect(() => () => current.current?.abort(), [step]);

  const runCheck = async (
    action: CheckAction,
    onError: (message: string) => void,
  ) => {
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    setIsChecking(true);
    try {
      await action(controller.signal);
    } catch (error) {
      if (controller.signal.aborted) return;
      onError(error instanceof Error ? error.message : String(error));
    } finally {
      if (current.current === controller) setIsChecking(false);
    }
  };

  return { isChecking, runCheck };
}
