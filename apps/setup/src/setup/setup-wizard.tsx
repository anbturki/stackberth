import { useEffect, useRef, useState } from "react";
import type { SetupState } from "stackberth/settings";
import { Button } from "@/components/ui/button";
import { AccountStep } from "./account-step";
import {
  type Draft,
  draftFrom,
  type Errors,
  toSetupInput,
  validateStep,
} from "./draft";
import { EmailStep } from "./email-step";
import { ExtrasStep } from "./extras-step";
import { InstallView } from "./install-view";
import { LocationStep } from "./location-step";
import { startInstall } from "./setup-api";
import type { StepProps } from "./step-props";
import { StepRail } from "./step-rail";
import { type Step, stepsFor } from "./steps";
import {
  type InstallProgress,
  useInstallProgress,
} from "./use-install-progress";
import { useStep } from "./use-step";

type FormStep = Exclude<Step, "install">;

const FORM_STEPS: Record<
  FormStep,
  {
    heading: string;
    intro: string;
    Body: (props: StepProps) => React.ReactNode;
  }
> = {
  location: {
    heading: "Where should Stackberth run?",
    intro: "You can change this later by running the same command again.",
    Body: LocationStep,
  },
  account: {
    heading: "Who runs it?",
    intro: "There are no passwords. You sign in with a code.",
    Body: AccountStep,
  },
  email: {
    heading: "How should it send email?",
    intro: "People sign in with a code sent by email, so this one is required.",
    Body: EmailStep,
  },
  extras: {
    heading: "What should it connect to?",
    intro: "All optional. Add them now, or run the command again later.",
    Body: ExtrasStep,
  },
};

function firstInvalidStep(steps: readonly Step[], target: Step, draft: Draft) {
  const before = steps.slice(0, steps.indexOf(target));
  return before.find(
    (step) => Object.keys(validateStep(step, draft)).length > 0,
  );
}

export function SetupWizard({ state }: { state: SetupState }) {
  const [draft, setDraft] = useState(() => draftFrom(state));
  const [errors, setErrors] = useState<Errors>({});
  const [requestError, setRequestError] = useState<string | null>(null);
  const { step: requested, goTo } = useStep();
  const progress = useInstallProgress();

  const isStarted = progress.step !== null;
  const isRunning = isStarted && !progress.failure && !progress.url;
  const steps = stepsFor(draft.placement);
  const known = steps.includes(requested) ? requested : "location";
  const reachable = firstInvalidStep(steps, known, draft) ?? known;
  const step = isStarted && requested === "install" ? "install" : reachable;
  const isLastForm = steps[steps.indexOf(step) + 1] === "install";

  const change = (changes: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...changes }));
    setErrors({});
  };
  const install = async () => {
    setRequestError(null);
    const incomplete = firstInvalidStep(steps, "install", draft);
    if (incomplete) {
      goTo(incomplete);
      return;
    }
    try {
      await startInstall(toSetupInput(draft));
      goTo("install");
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : String(error));
    }
  };
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const found = validateStep(step, draft);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    if (isLastForm) {
      void install();
      return;
    }
    goTo(steps[steps.indexOf(step) + 1]);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col md:flex-row">
      <nav aria-label="Setup steps" className="bg-muted p-4 md:w-60 md:p-6">
        <StepRail
          steps={steps}
          current={step}
          isLocked={isRunning}
          onSelect={goTo}
        />
      </nav>
      <main key={step} className="min-h-0 flex-1 overflow-auto">
        <div className="mx-auto flex max-w-xl flex-col gap-8 px-6 py-10">
          {step === "install" ? (
            <>
              <Heading {...installHeading(progress)} />
              <InstallView
                progress={progress}
                isLocal={draft.placement === "local"}
                onBack={() => goTo("location")}
                onRetry={install}
              />
            </>
          ) : (
            <FormStepView
              step={step}
              draft={draft}
              errors={errors}
              onChange={change}
              onSubmit={submit}
              submitLabel={isLastForm ? "Install" : "Continue"}
              onBack={step === "location" ? null : () => window.history.back()}
            />
          )}
          {requestError && (
            <p role="alert" className="text-sm text-err">
              {requestError}
            </p>
          )}
          {!progress.connected && (
            <p role="alert" className="text-sm text-err">
              The setup command in your terminal has stopped. Run it again to
              continue.
            </p>
          )}
        </div>
      </main>
    </div>
  );
}

function installHeading({ url, failure }: InstallProgress) {
  if (url) {
    return { title: "Stackberth is ready", intro: "Everything is running." };
  }
  if (failure) {
    return {
      title: "The installation stopped",
      intro: "Nothing is lost. Fix the problem below and try again.",
    };
  }
  return {
    title: "Installing",
    intro: "The first download can take a few minutes.",
  };
}

function Heading({ title, intro }: { title: string; intro: string }) {
  return (
    <header className="flex flex-col gap-2">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      <p className="text-sm text-muted-foreground">{intro}</p>
    </header>
  );
}

type FormStepViewProps = StepProps & {
  step: FormStep;
  submitLabel: string;
  onSubmit: (event: React.FormEvent) => void;
  onBack: (() => void) | null;
};

function FormStepView({
  step,
  submitLabel,
  onSubmit,
  onBack,
  ...props
}: FormStepViewProps) {
  const { heading, intro, Body } = FORM_STEPS[step];
  const form = useRef<HTMLFormElement>(null);
  const { errors } = props;

  useEffect(() => {
    if (Object.keys(errors).length === 0) return;
    form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [errors]);

  return (
    <form
      ref={form}
      noValidate
      onSubmit={onSubmit}
      className="flex flex-col gap-8"
    >
      <Heading title={heading} intro={intro} />
      <Body {...props} />
      <div className="flex gap-2">
        <Button type="submit">{submitLabel}</Button>
        {onBack && (
          <Button type="button" variant="ghost" onClick={onBack}>
            Back
          </Button>
        )}
      </div>
    </form>
  );
}
