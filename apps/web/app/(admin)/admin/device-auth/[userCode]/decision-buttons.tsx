"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import {
  approveAction,
  type DeviceAuthActionResult,
  denyAction,
} from "./actions";

export function DecisionButtons({
  userCode,
  clusterId,
  approveDisabled,
}: {
  userCode: string;
  clusterId: string;
  approveDisabled: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const run = (
    fn: () => Promise<DeviceAuthActionResult>,
    successMsg: (r: DeviceAuthActionResult & { ok: true }) => string,
    redirectTo: string,
  ) => {
    startTransition(async () => {
      let result: DeviceAuthActionResult;
      try {
        result = await fn();
      } catch (err) {
        toast.error("Action failed", {
          description: err instanceof Error ? err.message : String(err),
        });
        return;
      }
      if (result.ok) {
        toast.success(successMsg(result));
        router.push(redirectTo);
      } else {
        toast.error("Action failed", { description: result.message });
      }
    });
  };

  return (
    <div className="mt-4 flex gap-2">
      <button
        type="button"
        disabled={pending || approveDisabled}
        onClick={() =>
          run(
            () => approveAction(userCode),
            (r) =>
              r.hostClusterSlug
                ? `Approved: install.sh can now bootstrap ${r.hostClusterSlug}`
                : "Approved",
            `/admin/host-clusters/${clusterId}`,
          )
        }
        className="bg-primary text-primary-foreground rounded px-4 py-2 text-sm font-medium disabled:opacity-50"
      >
        {pending ? "Approving..." : "Approve"}
      </button>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          run(
            () => denyAction(userCode),
            () => "Denied",
            "/admin/host-clusters",
          )
        }
        className="bg-destructive text-destructive-foreground rounded px-4 py-2 text-sm font-medium disabled:opacity-50"
      >
        {pending ? "..." : "Deny"}
      </button>
    </div>
  );
}
