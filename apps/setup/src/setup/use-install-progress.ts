import { useEffect, useReducer } from "react";
import type { InstallStep, SetupEvent } from "stackberth/settings";
import { uncheckedIn } from "./checks";
import { subscribe } from "./setup-api";

const KEPT_LINES = 200;

export type InstallProgress = {
  connected: boolean;
  step: InstallStep | null;
  unchecked: string[];
  output: string[];
  failure: string | null;
  url: string | null;
  signInCode: string | null;
};

type Action = SetupEvent | { type: "connection"; connected: boolean };

const INITIAL: InstallProgress = {
  connected: true,
  step: null,
  unchecked: [],
  output: [],
  failure: null,
  url: null,
  signInCode: null,
};

function reduce(progress: InstallProgress, action: Action): InstallProgress {
  switch (action.type) {
    case "connection":
      return { ...progress, connected: action.connected };
    case "checked":
      return {
        ...INITIAL,
        connected: progress.connected,
        unchecked: uncheckedIn(action.reports),
      };
    case "step":
      return { ...progress, step: action.step };
    case "output":
      return {
        ...progress,
        output: [...progress.output, action.line].slice(-KEPT_LINES),
      };
    case "failed":
      return { ...progress, failure: action.message };
    case "ready":
      return { ...progress, url: action.url };
    case "sign-in-code":
      return { ...progress, signInCode: action.code };
  }
}

export function useInstallProgress(): InstallProgress {
  const [progress, dispatch] = useReducer(reduce, INITIAL);
  useEffect(
    () =>
      subscribe({
        onEvent: dispatch,
        onConnection: (connected) =>
          dispatch({ type: "connection", connected }),
      }),
    [],
  );
  return progress;
}
