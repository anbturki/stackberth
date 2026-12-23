"use client";

import { DEPLOY_TRIGGER } from "@aliturki/stackberth-common/schemas";
import { RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { deployService } from "@/lib/api-client";
import { extractApiError } from "@/lib/api-error";

// Manual redeploy: enqueue a fresh build of the current source (git -> latest
// commit, upload -> stored archive) and land on the live build view. There is
// no separate "Deploy" - first deploys happen automatically on upload / push.
export function RedeployServiceButton({
  serviceId,
  projectSlug,
  serviceSlug,
  disabledReason,
}: {
  serviceId: string;
  projectSlug: string;
  serviceSlug: string;
  disabledReason: string | null;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function onClick() {
    setPending(true);
    const res = await deployService(serviceId, {
      triggeredBy: DEPLOY_TRIGGER.MANUAL,
    });
    setPending(false);
    if (res.error) {
      toast.error(extractApiError(res.error));
      return;
    }
    toast.success("Redeploy started");
    if (res.data && "id" in res.data) {
      router.push(
        `/${projectSlug}?service=${serviceSlug}&build=${res.data.id}`,
      );
      return;
    }
    router.refresh();
  }

  return (
    <Button
      variant="outline"
      onClick={onClick}
      disabled={pending || disabledReason !== null}
      title={disabledReason ?? "Rebuild and deploy the current source"}
    >
      <RotateCcw className="mr-2 h-4 w-4" />
      {pending ? "Redeploying..." : "Redeploy"}
    </Button>
  );
}
