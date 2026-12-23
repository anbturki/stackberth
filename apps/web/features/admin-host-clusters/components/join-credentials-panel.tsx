"use client";

import { useCallback, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  issueHostClusterJoinKeyAction,
  type JoinKeyResult,
} from "@/app/(admin)/admin/host-clusters/[id]/actions";
import { CopyButton } from "@/components/copy-button";
import { Button } from "@/components/ui/button";

// The tag is stable config and always shown. The join key is not stored
// anywhere: each reveal issues a fresh single-use key, so it is rendered once
// and never re-fetched on remount.
export function JoinCredentialsPanel({
  clusterId,
  tailscaleTag,
}: {
  clusterId: string;
  tailscaleTag: string;
}) {
  const [pending, startTransition] = useTransition();
  const [authKey, setAuthKey] = useState<string | null>(null);

  const handleReveal = useCallback(() => {
    startTransition(async () => {
      let result: JoinKeyResult;
      try {
        result = await issueHostClusterJoinKeyAction(clusterId);
      } catch {
        toast.error("Could not issue a join key");
        return;
      }
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      setAuthKey(result.authKey);
      toast.success(
        `Join key issued, expires in ${Math.round(result.expirySeconds / 60)} minutes`,
      );
    });
  }, [clusterId]);

  return (
    <div className="flex flex-col gap-2">
      <Field label="Node join tag" value={tailscaleTag} />
      <p className="text-muted-foreground text-[11px]">
        Every node joins the tailnet under this tag for node-to-node addressing,
        in both API server reach modes. It is not the console's path to the API
        server.
      </p>
      {authKey ? (
        <Field label="Join key (shown once)" value={authKey} wrap />
      ) : (
        <Button
          variant="outline"
          size="sm"
          onClick={handleReveal}
          disabled={pending}
          className="self-start"
        >
          {pending ? "Issuing..." : "Reveal join key"}
        </Button>
      )}
    </div>
  );
}

// Local row: ReadOnlyField takes a plain string value, and these rows pair the
// value with a copy button.
function Field({
  label,
  value,
  wrap,
}: {
  label: string;
  value: string;
  wrap?: boolean;
}) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="flex items-center gap-1">
        <span
          className={wrap ? "font-mono text-xs break-all" : "font-mono text-xs"}
        >
          {value}
        </span>
        <CopyButton text={value} iconOnly />
      </dd>
    </div>
  );
}
