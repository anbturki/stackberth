import { useCallback, useEffect, useState } from "react";
import { STEPS, type Step } from "./steps";

const STEP_PARAM = "step";

function readStep(): Step {
  const value = new URLSearchParams(window.location.search).get(STEP_PARAM);
  return STEPS.find((step) => step === value) ?? "location";
}

export function useStep() {
  const [step, setStep] = useState(readStep);

  useEffect(() => {
    const syncFromUrl = () => setStep(readStep());
    window.addEventListener("popstate", syncFromUrl);
    return () => window.removeEventListener("popstate", syncFromUrl);
  }, []);

  const goTo = useCallback((next: Step) => {
    const url = new URL(window.location.href);
    url.searchParams.set(STEP_PARAM, next);
    window.history.pushState(null, "", url);
    setStep(next);
  }, []);

  return { step, goTo };
}
