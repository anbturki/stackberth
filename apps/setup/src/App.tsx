import { useEffect, useState } from "react";
import type { SetupState } from "stackberth/settings";
import { fetchState } from "@/setup/setup-api";
import { SetupWizard } from "@/setup/setup-wizard";

export function App() {
  const [state, setState] = useState<SetupState | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchState().then(setState, (cause: Error) => setError(cause.message));
  }, []);

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-3 px-6 py-4">
        <img src="/logo-mark.svg" alt="" className="size-6" />
        <span className="text-sm font-medium">Stackberth</span>
        {state && (
          <span className="font-mono text-xs text-muted-foreground">
            {state.version}
          </span>
        )}
      </header>
      {state ? (
        <SetupWizard state={state} />
      ) : (
        <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
          {error ?? "Loading"}
        </div>
      )}
    </div>
  );
}
