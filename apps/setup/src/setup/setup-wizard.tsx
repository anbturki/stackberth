import { useEffect, useRef, useState } from "react";
import {
  blocksInstall,
  type CheckReport,
  type CheckTarget,
  detectedRegion,
  type SetupState,
} from "stackberth/settings";
import { Button } from "@/components/ui/button";
import { AccountStep } from "./account-step";
import {
  type Notices,
  noticesIn,
  refusalsIn,
  stepOf,
  targetsOf,
} from "./checks";
import {
  type Draft,
  draftFrom,
  type Errors,
  toMailCheck,
  toSetupInput,
  validateStep,
  withStorageRegion,
} from "./draft";
import { EmailStep } from "./email-step";
import { ExtrasStep } from "./extras-step";
import { InstallView } from "./install-view";
import { LocationStep } from "./location-step";
import {
  checkCredentials,
  SettingsRefusedError,
  startInstall,
} from "./setup-api";
import type { StepProps } from "./step-props";
import { StepRail } from "./step-rail";
import { type Step, stepsFor } from "./steps";
import { useChecking } from "./use-checking";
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
  const [notices, setNotices] = useState<Notices>({});
  const [continueWithout, setContinueWithout] = useState<CheckTarget[]>([]);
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

  const { isChecking, runCheck } = useChecking(step);

  const clearFindings = () => {
    setErrors({});
    setNotices({});
    setRequestError(null);
  };
  const change = (changes: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...changes }));
    clearFindings();
    setContinueWithout((targets) =>
      targets.filter((target) => stepOf(target) !== step),
    );
  };
  const showFindings = (reports: readonly CheckReport[]) => {
    setErrors(refusalsIn(reports));
    setNotices(noticesIn(reports));
  };

  const whileChecking = (action: (signal: AbortSignal) => Promise<void>) => {
    clearFindings();
    void runCheck(action, setRequestError);
  };
  const checkMail = () =>
    whileChecking(async (signal) => {
      const reports = await checkCredentials(toMailCheck(draft), signal);
      if (reports.some((report) => blocksInstall(report, []))) {
        showFindings(reports);
        return;
      }
      goTo("extras");
    });
  const install = (skipped: CheckTarget[]) => {
    const incomplete = firstInvalidStep(steps, "install", draft);
    if (incomplete) {
      goTo(incomplete);
      return;
    }
    whileChecking(async (signal) => {
      const input = { ...toSetupInput(draft), continueWithout: skipped };
      try {
        await startInstall(input, signal);
        goTo("install");
      } catch (error) {
        if (!(error instanceof SettingsRefusedError)) throw error;
        const blocking = error.reports.filter((report) =>
          blocksInstall(report, skipped),
        );
        showFindings(blocking);
        const region = detectedRegion(error.reports);
        if (region) setDraft((current) => withStorageRegion(current, region));
        const targets = blocking.map(({ target }) => stepOf(target));
        goTo(targets.includes("email") ? "email" : "extras");
      }
    });
  };
  const goForward = (skipped: CheckTarget[]) => {
    if (isLastForm) {
      install(skipped);
      return;
    }
    goTo(steps[steps.indexOf(step) + 1]);
  };
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const found = validateStep(step, draft);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    if (step === "email" && draft.mailChange === "set") {
      checkMail();
      return;
    }
    goForward(continueWithout);
  };
  const unreachable = targetsOf(step).filter((target) => notices[target]);
  const canSkipCheck =
    unreachable.length > 0 && Object.keys(errors).length === 0;
  const skipCheck = () => {
    const skipped = [...continueWithout, ...unreachable];
    setContinueWithout(skipped);
    goForward(skipped);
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
                showsCode={draft.placement === "local" && !state.mailProvider}
                isChecking={isChecking}
                onBack={() => goTo("location")}
                onRetry={() => install(continueWithout)}
              />
            </>
          ) : (
            <FormStepView
              step={step}
              draft={draft}
              errors={errors}
              notices={notices}
              isChecking={isChecking}
              onSkipCheck={canSkipCheck ? skipCheck : null}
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
          {!progress.connected && !progress.url && (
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
  isChecking: boolean;
  onSkipCheck: (() => void) | null;
  onSubmit: (event: React.FormEvent) => void;
  onBack: (() => void) | null;
};

function FormStepView({
  step,
  submitLabel,
  isChecking,
  onSkipCheck,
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
      <div inert={isChecking} className="flex flex-col gap-8">
        <Body {...props} />
      </div>
      <div className="flex items-center gap-2">
        <Button type="submit" disabled={isChecking}>
          {submitLabel}
        </Button>
        {onBack && (
          <Button type="button" variant="ghost" onClick={onBack}>
            Back
          </Button>
        )}
        {onSkipCheck && (
          <Button type="button" variant="outline" onClick={onSkipCheck}>
            Continue without the check
          </Button>
        )}
        <p role="status" className="text-sm text-muted-foreground">
          {isChecking && "Checking your settings with each service"}
        </p>
      </div>
    </form>
  );
}
