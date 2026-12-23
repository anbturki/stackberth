"use client";

import { GitBranch, Loader2 } from "lucide-react";
import { usePlatformName } from "@/components/tenant/tenant-brand-provider";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useGithubInstall } from "../hooks/use-github-install";

export function ConnectGithubGate({ redirectPath }: { redirectPath: string }) {
  const { start, connecting } = useGithubInstall(redirectPath);
  const platform = usePlatformName();
  return (
    <div className="flex flex-col gap-4">
      <Alert>
        <GitBranch />
        <AlertTitle>Connect a GitHub account</AlertTitle>
        <AlertDescription>
          Services deploy from GitHub repos. Install the {platform} GitHub App
          on the account or org that owns the repo. You'll be sent back here
          when the install completes.
        </AlertDescription>
      </Alert>
      <Button
        type="button"
        onClick={start}
        disabled={connecting}
        className="self-start"
      >
        {connecting ? (
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        ) : (
          <GitBranch className="mr-2 h-4 w-4" />
        )}
        {connecting ? "Redirecting..." : "Connect GitHub account"}
      </Button>
    </div>
  );
}
