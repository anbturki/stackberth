"use client";

import { DEPLOY_TRIGGER } from "@aliturki/stackberth-common/schemas";
import { Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { UploadZone } from "@/features/new-app/components/upload-zone";
import type { UploadedSource } from "@/features/new-app/types";
import { deployService } from "@/lib/api-client";
import { extractApiError } from "@/lib/api-error";

// Upload-sourced apps have no repo to pull from, so the primary action is to
// ship a fresh archive. Reuses the new-app upload widget, then deploys with
// the new archiveKey and lands on the live build view.
export function UploadNewVersionButton({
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
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);

  async function onUploaded(source: UploadedSource) {
    setPending(true);
    const res = await deployService(serviceId, {
      triggeredBy: DEPLOY_TRIGGER.MANUAL,
      archiveKey: source.key,
    });
    setPending(false);
    if (res.error) {
      toast.error(extractApiError(res.error));
      return;
    }
    toast.success("Deploying new version");
    setOpen(false);
    if (res.data && "id" in res.data) {
      router.push(
        `/${projectSlug}?service=${serviceSlug}&build=${res.data.id}`,
      );
      return;
    }
    router.refresh();
  }

  return (
    <Dialog open={open} onOpenChange={pending ? undefined : setOpen}>
      <DialogTrigger asChild>
        <Button
          disabled={disabledReason !== null}
          title={disabledReason ?? undefined}
        >
          <Upload className="mr-2 h-4 w-4" />
          Upload new version
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Upload new version</DialogTitle>
          <DialogDescription>
            Drop a new archive to build and deploy. Build settings and variables
            carry over.
          </DialogDescription>
        </DialogHeader>
        <UploadZone
          hint="replaces the current source"
          onUploaded={(source) => void onUploaded(source)}
        />
        {pending ? (
          <p className="text-muted-foreground text-[12px]">
            Starting deploy...
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
