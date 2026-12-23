"use client";

import { useCallback, useTransition } from "react";
import { toast } from "sonner";
import {
  type BootstrapResult,
  bootstrapHostClusterAction,
} from "@/app/(admin)/admin/host-clusters/[id]/actions";
import { useShowBootstrapSecret } from "./bootstrap-secret-dialog";

export const BOOTSTRAP_BUTTON_VARIANTS = [
  "primary",
  "amber",
  "destructive",
] as const;
export type BootstrapButtonVariant = (typeof BOOTSTRAP_BUTTON_VARIANTS)[number];

const COLOR_CLASS: Record<BootstrapButtonVariant, string> = {
  primary: "bg-primary text-primary-foreground",
  amber: "bg-amber-600 text-white",
  destructive: "bg-destructive text-destructive-foreground",
};

export function BootstrapButton({
  clusterId,
  clusterSlug,
  label,
  variant,
}: {
  clusterId: string;
  clusterSlug: string;
  label: string;
  variant: BootstrapButtonVariant;
}) {
  const [pending, startTransition] = useTransition();
  // Dialog lives at page level via BootstrapSecretDialogProvider so it
  // survives this button unmounting when bootstrapState flips ready/failed.
  const showSecret = useShowBootstrapSecret();

  const handleBootstrap = useCallback(() => {
    startTransition(async () => {
      let result: BootstrapResult;
      try {
        result = await bootstrapHostClusterAction(clusterId);
      } catch (err) {
        toast.error("Bootstrap failed", {
          description: err instanceof Error ? err.message : String(err),
        });
        return;
      }
      if (!result.ok) {
        toast.error("Bootstrap failed", { description: result.message });
        return;
      }
      toast.success(`Host is ${result.state}`);
      showSecret({
        clusterId,
        clusterSlug,
        secret: result.tailscaleOauthClientSecret,
      });
    });
  }, [clusterId, clusterSlug, showSecret]);

  return (
    <button
      type="button"
      disabled={pending}
      onClick={handleBootstrap}
      className={`rounded px-3 py-1.5 text-[12px] font-medium disabled:opacity-60 ${COLOR_CLASS[variant]}`}
    >
      {pending ? "Working..." : label}
    </button>
  );
}
