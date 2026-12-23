"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api-client";
import { extractApiError } from "@/lib/api-error";

const STEP = {
  ask: "ask",
  submitting: "submitting",
  declined: "declined",
} as const;
type Step = (typeof STEP)[keyof typeof STEP];

export function ConnectForm({ request }: { request: string }) {
  const [step, setStep] = useState<Step>(STEP.ask);

  async function onAllow() {
    setStep(STEP.submitting);
    const { data, error } = await api.api.integrations.github[
      "install-request"
    ].post({ request });
    if (error) {
      toast.error(extractApiError(error));
      setStep(STEP.ask);
      return;
    }
    window.location.assign(data.url);
  }

  if (step === STEP.declined) {
    return (
      <p className="text-[13px]">
        Not connected. You can close this page, and remove the app in your
        GitHub settings.
      </p>
    );
  }

  return (
    <div className="flex gap-2">
      <Button
        type="button"
        disabled={step === STEP.submitting}
        onClick={onAllow}
      >
        Connect
      </Button>
      <Button
        type="button"
        variant="outline"
        disabled={step === STEP.submitting}
        onClick={() => setStep(STEP.declined)}
      >
        Do not connect
      </Button>
    </div>
  );
}
