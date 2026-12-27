import { useState } from "react";
import { Button } from "@/components/ui/button";
import { InstallOutput, InstallProgressList } from "./install-progress";
import { finishSetup } from "./setup-api";
import type { InstallProgress } from "./use-install-progress";

type InstallViewProps = {
  progress: InstallProgress;
  showsCode: boolean;
  isChecking: boolean;
  onBack: () => void;
  onRetry: () => void;
};

export function InstallView({
  progress,
  showsCode,
  isChecking,
  onBack,
  onRetry,
}: InstallViewProps) {
  if (progress.url) {
    return (
      <>
        <Ready
          url={progress.url}
          code={progress.signInCode}
          showsCode={showsCode}
        />
        <UncheckedList messages={progress.unchecked} />
      </>
    );
  }
  return (
    <>
      <InstallProgressList progress={progress} />
      {progress.failure && (
        <div role="alert" className="flex flex-col gap-3">
          <pre className="max-h-64 overflow-auto bg-err-bg p-4 font-mono text-xs whitespace-pre-wrap">
            {progress.failure}
          </pre>
          <div className="flex gap-2">
            <Button type="button" disabled={isChecking} onClick={onRetry}>
              Try again
            </Button>
            <Button type="button" variant="outline" onClick={onBack}>
              Change the settings
            </Button>
          </div>
        </div>
      )}
      <UncheckedList messages={progress.unchecked} />
      <InstallOutput lines={progress.output} />
    </>
  );
}

function UncheckedList({ messages }: { messages: readonly string[] }) {
  if (messages.length === 0) return null;
  return (
    <section className="flex flex-col gap-2 bg-muted p-4 text-sm">
      <h2 className="font-medium">Not checked</h2>
      <ul className="flex list-disc flex-col gap-1 pl-4 text-muted-foreground">
        {messages.map((message) => (
          <li key={message}>{message}</li>
        ))}
      </ul>
    </section>
  );
}

type ReadyProps = { url: string; code: string | null; showsCode: boolean };

function Ready({ url, code, showsCode }: ReadyProps) {
  const [isFinished, setIsFinished] = useState(false);
  const finish = async () => {
    await finishSetup();
    setIsFinished(true);
  };
  if (isFinished) {
    return <p className="text-sm">All set. You can close this page.</p>;
  }
  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm">
        Stackberth is running at <span className="font-medium">{url}</span>.
        Open it and sign in with your email address.
      </p>
      {showsCode ? <LocalCode code={code} /> : <EmailNotice />}
      <div className="flex gap-2">
        <Button asChild>
          <a href={url} target="_blank" rel="noreferrer">
            Open Stackberth
          </a>
        </Button>
        <Button type="button" variant="outline" onClick={finish}>
          Finish setup
        </Button>
      </div>
    </div>
  );
}

function LocalCode({ code }: { code: string | null }) {
  return (
    <div className="flex flex-col gap-2 bg-muted p-4" aria-live="polite">
      <p className="text-sm text-muted-foreground">
        {code
          ? "Your sign-in code"
          : "No email is sent from this computer. Your sign-in code appears here when you ask for one."}
      </p>
      {code && (
        <p className="font-mono text-3xl tracking-widest select-all">{code}</p>
      )}
      <p className="text-sm text-muted-foreground">
        Later, run{" "}
        <code className="font-mono text-foreground">npx stackberth code</code>{" "}
        to see it.
      </p>
    </div>
  );
}

function EmailNotice() {
  return (
    <p className="text-sm text-muted-foreground">
      The sign-in code arrives by email.
    </p>
  );
}
